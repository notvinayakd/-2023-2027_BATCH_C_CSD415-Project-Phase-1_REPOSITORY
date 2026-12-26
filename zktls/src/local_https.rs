//! Puts HTTPS in front of the courier running on this computer, because a proof needs HTTPS.
//! A courier that is online already has it and does not need this.

use anyhow::{Context, Result};
use std::{net::SocketAddr, path::Path, sync::Arc, time::Duration};
use tokio::{io::copy_bidirectional, net::{TcpListener, TcpStream}, time::timeout};
use tokio_rustls::{TlsAcceptor, rustls::{ServerConfig, crypto::ring, pki_types::PrivatePkcs8KeyDer, version::TLS12}};

/// Makes a fresh certificate for "localhost", saves the public part to `ca_file`, and serves.
/// The private keys stay in memory and are gone when the program stops.
pub async fn serve(listen: SocketAddr, courier: String, ca_file: &Path) -> Result<()> {
    let mut ca = rcgen::CertificateParams::new(Vec::<String>::new())?;
    ca.is_ca = rcgen::IsCa::Ca(rcgen::BasicConstraints::Constrained(0));
    ca.distinguished_name.push(rcgen::DnType::CommonName, "TrustLC local courier");
    let ca_key = rcgen::KeyPair::generate()?;
    let ca_cert = ca.self_signed(&ca_key)?;
    let issuer = rcgen::Issuer::new(ca, ca_key);
    let key = rcgen::KeyPair::generate()?;
    let cert = rcgen::CertificateParams::new(vec!["localhost".to_string()])?.signed_by(&key, &issuer)?;

    if let Some(folder) = ca_file.parent() {
        std::fs::create_dir_all(folder)?;
    }
    let listener = TcpListener::bind(listen).await.with_context(|| format!("Port {} is taken", listen.port()))?;
    std::fs::write(ca_file, ca_cert.pem()).with_context(|| format!("Could not write {}", ca_file.display()))?;

    // TLS 1.2, because this TLSNotary release cannot prove TLS 1.3 yet.
    #[allow(deprecated)] // post-quantum keys are not needed on this computer
    let config = ServerConfig::builder_with_provider(Arc::new(ring::default_provider()))
        .with_protocol_versions(&[&TLS12])?
        .with_no_client_auth()
        .with_single_cert(vec![cert.der().clone()], PrivatePkcs8KeyDer::from(key.serialize_der()).into())?;
    let acceptor = TlsAcceptor::from(Arc::new(config));
    println!("Courier with HTTPS on https://localhost:{}", listen.port());
    loop {
        let Ok((socket, _)) = listener.accept().await else {
            tokio::time::sleep(Duration::from_millis(200)).await;
            continue;
        };
        let (acceptor, courier) = (acceptor.clone(), courier.clone());
        tokio::spawn(async move {
            let run = async {
                let mut outside = timeout(Duration::from_secs(10), acceptor.accept(socket)).await??;
                let mut inside = TcpStream::connect(&courier).await?;
                copy_bidirectional(&mut outside, &mut inside).await?;
                anyhow::Ok(())
            };
            if let Err(e) = run.await {
                eprintln!("Courier HTTPS: {e}");
            }
        });
    }
}
