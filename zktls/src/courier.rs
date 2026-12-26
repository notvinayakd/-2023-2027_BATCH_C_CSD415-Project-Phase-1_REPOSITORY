//! Where the courier is, and which certificates its website may show.

use anyhow::{Context, Result, bail, ensure};
use std::path::PathBuf;
use tlsn::webpki::{CertificateDer, RootCertStore};

#[derive(Clone, Debug)]
pub struct Courier {
    pub host: String,
    pub port: u16,
    pub roots: RootCertStore,
}

impl Courier {
    /// `url` is an https address such as `https://courier.example.com`.
    /// `extra_ca` is only for the courier on this computer, which has no public certificate.
    pub fn new(url: &str, extra_ca: Option<&PathBuf>) -> Result<Self> {
        let Some(rest) = url.trim().strip_prefix("https://") else {
            bail!("The courier address must start with https://, not {url}");
        };
        let authority = rest.trim_end_matches('/');
        ensure!(!authority.contains(['/', '@', '?', '#']), "Give only the courier's site address, without a path.");
        let (host, port) = match authority.split_once(':') {
            Some((host, port)) => (host, port.parse().context("The courier's port is not a number")?),
            None => (authority, 443),
        };
        ensure!(!host.is_empty(), "The courier address has no name in it.");

        let roots = match extra_ca {
            Some(path) => {
                let pem = std::fs::read(path).with_context(|| format!("Could not read {}", path.display()))?;
                let cert = CertificateDer::from_pem_slice(&pem)
                    .map_err(|_| anyhow::anyhow!("{} is not a certificate", path.display()))?;
                RootCertStore { roots: vec![cert] }
            }
            None => RootCertStore::mozilla(),
        };
        Ok(Self { host: host.to_lowercase(), port, roots })
    }

    /// The Host header a browser would send.
    pub fn host_header(&self) -> String {
        if self.port == 443 { self.host.clone() } else { format!("{}:{}", self.host, self.port) }
    }
}

pub fn record_path(tracking_no: &str) -> String {
    format!("/api/track/{tracking_no}")
}

/// Tracking numbers are the only thing a caller chooses, so they are kept to plain characters.
pub fn check_tracking_no(text: &str) -> Result<()> {
    let ok = (5..=40).contains(&text.len())
        && text.bytes().all(|b| b.is_ascii_uppercase() || b.is_ascii_digit() || b == b'-');
    ensure!(ok, "That is not a tracking number.");
    Ok(())
}
