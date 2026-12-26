//! The prover opens the courier's page through an attestor and proves what it said.
//!
//! Nobody has to trust it. It cannot change the page, only refuse to help, so anyone may run one.

use anyhow::{Context, Result, ensure};
use http_body_util::{BodyExt, Empty};
use hyper::{Request, body::Bytes};
use hyper_util::rt::TokioIo;
use std::{future::IntoFuture, net::SocketAddr, sync::Arc, time::Duration};
use tlsn::{
    Session,
    config::{prove::ProveConfig, prover::ProverConfig, tls::TlsClientConfig, tls_commit::proxy::ProxyTlsConfig},
    connection::{DnsName, ServerName},
};
use tokio::{io::AsyncReadExt, net::{TcpListener, TcpStream}, sync::Semaphore, time::timeout};
use tokio_util::compat::{FuturesAsyncReadCompatExt, TokioAsyncReadCompatExt};

use crate::courier::{Courier, check_tracking_no, record_path};

/// Proofs are heavy work, so only a few run at once.
const AT_ONCE: usize = 3;
pub const PROOF_LIMIT: Duration = Duration::from_secs(90);

pub async fn serve(listen: SocketAddr, courier: Courier) -> Result<()> {
    let listener = TcpListener::bind(listen).await.with_context(|| format!("Port {} is taken", listen.port()))?;
    println!("Prover ready on {listen}, for {}", courier.host_header());
    let slots = Arc::new(Semaphore::new(AT_ONCE));
    loop {
        let (socket, from) = match listener.accept().await {
            Ok(x) => x,
            Err(e) => {
                eprintln!("Prover: could not take a connection: {e}");
                tokio::time::sleep(Duration::from_millis(200)).await;
                continue;
            }
        };
        let (courier, slots) = (courier.clone(), slots.clone());
        tokio::spawn(async move {
            let Ok(_slot) = slots.acquire_owned().await else { return };
            match timeout(PROOF_LIMIT, answer(socket, &courier)).await {
                Ok(Ok(no)) => println!("Prover: proved {no} to {from}"),
                Ok(Err(e)) => eprintln!("Prover: failed for {from}: {e:#}"),
                Err(_) => eprintln!("Prover: gave up on {from}, it took too long"),
            }
        });
    }
}

async fn answer(mut socket: TcpStream, courier: &Courier) -> Result<String> {
    socket.set_nodelay(true)?;
    // The attestor first says which shipment it wants: one length byte, then the number.
    let length = timeout(Duration::from_secs(10), socket.read_u8()).await?? as usize;
    let mut tracking_no = vec![0; length];
    timeout(Duration::from_secs(10), socket.read_exact(&mut tracking_no)).await??;
    let tracking_no = String::from_utf8(tracking_no)?;
    check_tracking_no(&tracking_no)?;

    let (driver, mut handle) = Session::new(socket.compat()).split();
    let driver = tokio::spawn(driver);

    let name = DnsName::try_from(courier.host.as_str())?;
    let prover = handle
        .new_prover(ProverConfig::builder().build()?)?
        .commit(ProxyTlsConfig::builder().server_name(name.clone()).build()?)
        .await?;
    let (tls, prover) = prover.connect(
        TlsClientConfig::builder()
            .server_name(ServerName::Dns(name))
            .root_store(courier.roots.clone())
            .build()?,
    )?;
    let prover = tokio::spawn(prover.into_future());

    let (mut sender, connection) =
        hyper::client::conn::http1::handshake(TokioIo::new(tls.compat())).await?;
    let connection = tokio::spawn(connection);
    let request = Request::get(record_path(&tracking_no))
        .header("Host", courier.host_header())
        .header("Accept", "application/json")
        .header("Accept-Encoding", "identity")
        .header("Connection", "close")
        .body(Empty::<Bytes>::new())?;
    let page = sender.send_request(request).await.context("The courier did not answer")?;
    page.into_body().collect().await.context("The courier's answer broke off")?;
    drop(sender);
    let _ = connection.await;

    let mut prover = prover.await??;
    let (sent, received) = (prover.transcript().sent().len(), prover.transcript().received().len());
    ensure!(received > 0, "The courier's answer is empty");
    // The record is public, so nothing is hidden.
    let mut reveal = ProveConfig::builder(prover.transcript());
    reveal.server_identity();
    reveal.reveal_sent(&(0..sent))?;
    reveal.reveal_recv(&(0..received))?;
    let reveal = reveal.build()?;
    prover.prove(&reveal).await?;
    prover.close().await?;
    handle.close();
    driver.await??;
    Ok(tracking_no)
}
