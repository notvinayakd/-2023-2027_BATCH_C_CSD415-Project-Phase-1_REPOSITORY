//! trustlc-witness: proves and checks what the courier's website says about a shipment.
//!
//!   witness local     everything on one computer, for a courier at http://localhost:4000
//!   witness attestor  the checker an attestor runs
//!   witness prover    the helper that makes proofs; anyone may run it

mod attestor;
mod courier;
mod local_https;
mod prover;
mod record;

use anyhow::Result;
use clap::{Args, Parser, Subcommand};
use courier::Courier;
use std::{net::SocketAddr, path::PathBuf};

#[derive(Parser)]
#[command(version, about)]
struct Cli {
    #[command(subcommand)]
    command: Command,
}

#[derive(Args)]
struct Site {
    /// The courier's address, such as https://courier.example.com
    #[arg(long, env = "COURIER_URL")]
    courier: String,
    /// Trust only this certificate file. For a courier on this computer
    #[arg(long, env = "COURIER_CA")]
    ca: Option<PathBuf>,
}

#[derive(Subcommand)]
enum Command {
    /// Run the checker, the prover and HTTPS for the courier, all on this computer
    Local {
        #[arg(long, default_value = "localhost:4000")]
        courier: String,
        #[arg(long, default_value = "http://localhost:5173")]
        app: Vec<String>,
        #[arg(long, default_value = "data")]
        data: PathBuf,
    },
    /// Run an attestor's checker
    Attestor {
        #[command(flatten)]
        site: Site,
        /// Where the prover is, such as 127.0.0.1:7048
        #[arg(long, env = "PROVER", default_value = "127.0.0.1:7048")]
        prover: String,
        /// The address of the TrustLC app that may ask. Repeat for more
        #[arg(long, env = "APP_URL", value_delimiter = ',', default_value = "http://localhost:5173")]
        app: Vec<String>,
        #[arg(long, default_value = "127.0.0.1:7047")]
        listen: SocketAddr,
    },
    /// Run a prover
    Prover {
        #[command(flatten)]
        site: Site,
        #[arg(long, default_value = "127.0.0.1:7048")]
        listen: SocketAddr,
    },
}

#[tokio::main]
async fn main() {
    let work = run(Cli::parse().command);
    let result = tokio::select! {
        result = work => result,
        _ = tokio::signal::ctrl_c() => Ok(()),
    };
    if let Err(e) = result {
        eprintln!("\n{e:#}\n");
        std::process::exit(1);
    }
}

async fn run(command: Command) -> Result<()> {
    match command {
        Command::Attestor { site, prover, app, listen } => {
            attestor::serve(listen, Courier::new(&site.courier, site.ca.as_ref())?, prover, &app).await
        }
        Command::Prover { site, listen } => {
            prover::serve(listen, Courier::new(&site.courier, site.ca.as_ref())?).await
        }
        Command::Local { courier, app, data } => {
            let local = |port| SocketAddr::from(([127, 0, 0, 1], port));
            let ca = data.join("courier-ca.pem");
            let _ = std::fs::remove_file(&ca); // from an earlier start
            let https = tokio::spawn({
                let ca = ca.clone();
                async move { local_https::serve(local(4443), courier, &ca).await }
            });
            while !ca.exists() && !https.is_finished() {
                tokio::time::sleep(std::time::Duration::from_millis(50)).await;
            }
            if https.is_finished() {
                return https.await?;
            }
            let site = Courier::new("https://localhost:4443", Some(&ca))?;
            tokio::try_join!(
                async { https.await? },
                prover::serve(local(7048), site.clone()),
                attestor::serve(local(7047), site.clone(), "127.0.0.1:7048".into(), &app),
            )?;
            Ok(())
        }
    }
}
