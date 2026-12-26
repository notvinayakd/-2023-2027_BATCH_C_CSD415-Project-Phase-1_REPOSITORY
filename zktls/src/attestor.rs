//! The attestor's own checker. It carries the encrypted traffic to the courier itself, then
//! verifies the prover's proof, so it knows what the courier's website really said.

use anyhow::{Context, Result, bail, ensure};
use axum::{
    Json, Router,
    extract::{Path, State},
    http::{HeaderValue, Method, StatusCode},
    response::{IntoResponse, Response},
    routing::get,
};
use serde_json::{Map, Value, json};
use std::{net::SocketAddr, sync::Arc, time::{Instant, SystemTime, UNIX_EPOCH}};
use tlsn::{
    Session,
    config::verifier::VerifierConfig,
    connection::ServerName,
    verifier::{VerifierCommitStart, VerifierOutput},
};
use tokio::{io::AsyncWriteExt, net::TcpStream, sync::Semaphore, time::timeout};
use tokio_util::compat::TokioAsyncReadCompatExt;
use tower_http::cors::CorsLayer;

use crate::{courier::{Courier, check_tracking_no}, prover::PROOF_LIMIT, record};

struct Shared {
    courier: Courier,
    prover: String,
    slots: Semaphore,
}

pub async fn serve(listen: SocketAddr, courier: Courier, prover: String, apps: &[String]) -> Result<()> {
    // Only the TrustLC app may ask from a browser.
    let origins = apps
        .iter()
        .map(|o| o.trim_end_matches('/').parse::<HeaderValue>().context("An app address cannot be read"))
        .collect::<Result<Vec<_>>>()?;
    let cors = CorsLayer::new().allow_origin(origins).allow_methods([Method::GET]).allow_private_network(true);
    let site = courier.host_header();
    let shared = Arc::new(Shared { courier, prover, slots: Semaphore::new(3) });
    let app = Router::new()
        .route("/", get(status))
        .route("/check/{tracking_no}", get(check))
        .layer(cors)
        .with_state(shared);
    let listener =
        tokio::net::TcpListener::bind(listen).await.with_context(|| format!("Port {} is taken", listen.port()))?;
    println!("Attestor checker ready on http://{listen}, for {site}");
    Ok(axum::serve(listener, app).await?)
}

async fn status(State(shared): State<Arc<Shared>>) -> Json<Value> {
    Json(json!({ "service": "trustlc-witness", "courier": format!("https://{}", shared.courier.host_header()) }))
}

async fn check(State(shared): State<Arc<Shared>>, Path(tracking_no): Path<String>) -> Response {
    if let Err(e) = check_tracking_no(&tracking_no) {
        return (StatusCode::BAD_REQUEST, Json(json!({ "message": format!("{e}") }))).into_response();
    }
    let Ok(_slot) = shared.slots.acquire().await else {
        return StatusCode::SERVICE_UNAVAILABLE.into_response();
    };
    let started = Instant::now();
    let result = timeout(PROOF_LIMIT, verify(&shared.courier, &shared.prover, &tracking_no))
        .await
        .unwrap_or_else(|_| Err(anyhow::anyhow!("The proof took too long")));
    match result {
        Ok(record) => {
            println!("Attestor: verified {tracking_no}: {}", record.get("status").unwrap_or(&Value::Null));
            Json(json!({
                "record": record,
                "site": shared.courier.host_header(),
                "checkedAt": SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs()),
                "tookMs": started.elapsed().as_millis() as u64,
            }))
            .into_response()
        }
        Err(e) => {
            eprintln!("Attestor: {tracking_no} not verified: {e:#}");
            (StatusCode::BAD_GATEWAY, Json(json!({ "message": format!("{e}") }))).into_response()
        }
    }
}

pub async fn verify(courier: &Courier, prover: &str, tracking_no: &str) -> Result<Map<String, Value>> {
    let mut socket = TcpStream::connect(prover).await.context("The prover is not running")?;
    socket.set_nodelay(true)?;
    socket.write_u8(u8::try_from(tracking_no.len())?).await?;
    socket.write_all(tracking_no.as_bytes()).await?;

    let (driver, mut handle) = Session::new(socket.compat()).split();
    let driver = tokio::spawn(driver);
    let config = VerifierConfig::builder().root_store(courier.roots.clone()).build()?;
    let verifier = handle.new_verifier(config)?;
    let VerifierCommitStart::Proxy(verifier) = verifier.commit().await.context("The prover refused")? else {
        bail!("The prover asked for another kind of proof");
    };
    // This connection is the attestor's own. The prover never chooses where it goes.
    let website = TcpStream::connect((courier.host.as_str(), courier.port))
        .await
        .context("The courier's website does not answer")?;
    website.set_nodelay(true)?;
    let verifier = verifier.accept().await?.run(website.compat()).await.context("The connection to the courier broke off")?;

    let verifier = verifier.verify().await.context("The prover gave no proof")?;
    if !verifier.request().server_identity() {
        bail!("The proof does not name the website");
    }
    let (VerifierOutput { server_name, transcript, .. }, verifier) =
        verifier.accept().await.context("The proof is false")?;
    verifier.close().await?;
    handle.close();
    driver.await??;

    let ServerName::Dns(name) = server_name.context("The proof does not name the website")?;
    ensure!(name.as_str() == courier.host, "The proof is about another site");
    let transcript = transcript.context("The proof shows no page")?;
    let hidden = "The proof hides part of the page";
    let sent = transcript.sent_unsafe(transcript.len_sent()).context(hidden)?;
    let received = transcript.received_unsafe(transcript.len_received()).context(hidden)?;
    ensure!(transcript.is_complete(), hidden);
    record::read(&sent, &received, &courier.host_header(), tracking_no)
}
