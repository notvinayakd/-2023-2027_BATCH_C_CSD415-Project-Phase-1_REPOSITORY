//! Reads the courier's record out of a proven web page and checks it.

use anyhow::{Context, Result, bail, ensure};
use serde_json::{Map, Value};
use sha2::{Digest, Sha256};

use crate::courier::record_path;

/// Checks the proven request and answer, and returns the record in them.
///
/// The prover wrote the request, so it is not believed: it must be exactly the page we asked for.
pub fn read(sent: &[u8], received: &[u8], host_header: &str, tracking_no: &str) -> Result<Map<String, Value>> {
    check_request(sent, host_header, tracking_no)?;
    let body = read_answer(received)?;
    let record: Map<String, Value> =
        serde_json::from_slice(&body).context("The courier's page is not a record")?;
    ensure!(
        record.get("trackingNo").and_then(Value::as_str) == Some(tracking_no),
        "The courier answered about another shipment"
    );
    check_fingerprint(&record)?;
    Ok(record)
}

fn check_request(sent: &[u8], host_header: &str, tracking_no: &str) -> Result<()> {
    let mut headers = [httparse::EMPTY_HEADER; 32];
    let mut request = httparse::Request::new(&mut headers);
    let end = match request.parse(sent).context("The proven request cannot be read")? {
        httparse::Status::Complete(end) => end,
        httparse::Status::Partial => bail!("The proven request is cut off"),
    };
    // Anything after the headers could be a second request with a second answer.
    ensure!(end == sent.len(), "The proven request holds more than one page");
    ensure!(request.method == Some("GET"), "The proven request is not a plain reading");
    ensure!(request.path == Some(record_path(tracking_no).as_str()), "The proof is about another page");
    let mut hosts = request.headers.iter().filter(|h| h.name.eq_ignore_ascii_case("host"));
    let host = hosts.next().context("The proven request names no site")?;
    ensure!(hosts.next().is_none(), "The proven request names two sites");
    ensure!(host.value == host_header.as_bytes(), "The proof is about another site");
    Ok(())
}

fn read_answer(received: &[u8]) -> Result<Vec<u8>> {
    let mut headers = [httparse::EMPTY_HEADER; 64];
    let mut answer = httparse::Response::new(&mut headers);
    let start = match answer.parse(received).context("The proven answer cannot be read")? {
        httparse::Status::Complete(start) => start,
        httparse::Status::Partial => bail!("The proven answer is cut off"),
    };
    match answer.code {
        Some(200) => {}
        Some(404) => bail!("The courier does not know this tracking number"),
        code => bail!("The courier answered with error {}", code.unwrap_or(0)),
    }
    let header = |name: &str| {
        answer.headers.iter().find(|h| h.name.eq_ignore_ascii_case(name)).map(|h| h.value)
    };
    ensure!(header("content-encoding").is_none(), "The proven answer is compressed");
    let body = &received[start..];
    if header("transfer-encoding").is_some_and(|v| v.eq_ignore_ascii_case(b"chunked")) {
        return unchunk(body);
    }
    let length: usize = std::str::from_utf8(header("content-length").context("The proven answer has no length")?)?
        .trim()
        .parse()
        .context("The proven answer has no length")?;
    ensure!(body.len() == length, "The proven answer is cut off");
    Ok(body.to_vec())
}

fn unchunk(mut rest: &[u8]) -> Result<Vec<u8>> {
    let mut body = Vec::new();
    loop {
        let Ok(httparse::Status::Complete((start, size))) = httparse::parse_chunk_size(rest) else {
            bail!("The proven answer is cut off");
        };
        if size == 0 {
            return Ok(body);
        }
        let size = usize::try_from(size)?;
        let end = start.checked_add(size).context("The proven answer is cut off")?;
        ensure!(rest.get(end..end + 2) == Some(b"\r\n"), "The proven answer is cut off");
        body.extend_from_slice(&rest[start..end]);
        rest = &rest[end + 2..];
    }
}

/// `recordHash` is the SHA-256 of the other fields, in order, as JSON without spaces.
fn check_fingerprint(record: &Map<String, Value>) -> Result<()> {
    let mut plain = record.clone();
    let claimed = plain.shift_remove("recordHash").context("The record has no fingerprint")?;
    let actual = hex::encode(Sha256::digest(serde_json::to_vec(&plain)?));
    ensure!(claimed.as_str() == Some(actual.as_str()), "The record does not match its fingerprint");
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    const HOST: &str = "courier.example";
    const NO: &str = "TRK-10001";

    fn request(path: &str) -> Vec<u8> {
        format!("GET {path} HTTP/1.1\r\nHost: {HOST}\r\nConnection: close\r\n\r\n").into_bytes()
    }
    fn body(no: &str) -> String {
        let plain = format!(r#"{{"trackingNo":"{no}","status":"Delivered","statusCode":5,"weightKg":184.5}}"#);
        let hash = hex::encode(Sha256::digest(plain.as_bytes()));
        let mut value: Map<String, Value> = serde_json::from_str(&plain).unwrap();
        value.insert("recordHash".into(), hash.into());
        serde_json::to_string_pretty(&value).unwrap()
    }
    fn answer(body: &str) -> Vec<u8> {
        format!("HTTP/1.1 200 OK\r\nContent-Length: {}\r\n\r\n{body}", body.len()).into_bytes()
    }
    fn why(sent: &[u8], received: &[u8]) -> String {
        read(sent, received, HOST, NO).unwrap_err().to_string()
    }
    fn good() -> Vec<u8> {
        request(&record_path(NO))
    }

    #[test]
    fn accepts_the_page_that_was_asked_for() {
        let record = read(&good(), &answer(&body(NO)), HOST, NO).unwrap();
        assert_eq!(record["statusCode"], 5);
    }

    #[test]
    fn accepts_an_answer_in_chunks() {
        let text = body(NO);
        let (a, b) = text.split_at(20);
        let sent = format!(
            "HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n{:x}\r\n{a}\r\n{:x}\r\n{b}\r\n0\r\n\r\n",
            a.len(), b.len()
        );
        assert!(read(&good(), sent.as_bytes(), HOST, NO).is_ok());
        assert!(why(&good(), &sent.as_bytes()[..sent.len() - 40]).contains("cut off"));
    }

    #[test]
    fn refuses_another_page_site_or_shipment() {
        let ok = answer(&body(NO));
        assert!(why(&request("/api/track/TRK-10002"), &ok).contains("another page"));
        let site = String::from_utf8(good()).unwrap().replace(HOST, "evil.example");
        assert!(why(site.as_bytes(), &ok).contains("another site"));
        assert!(why(&good(), &answer(&body("TRK-10002"))).contains("another shipment"));
    }

    #[test]
    fn refuses_a_second_request_hidden_behind_the_first() {
        let two = [good(), good()].concat();
        assert!(why(&two, &answer(&body(NO))).contains("more than one page"));
    }

    #[test]
    fn refuses_a_changed_record_and_an_error_page() {
        let changed = body(NO).replace("184.5", "18.5");
        assert!(why(&good(), &answer(&changed)).contains("fingerprint"));
        assert!(why(&good(), b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n").contains("does not know"));
        assert!(why(&good(), &answer(&body(NO))[..60]).contains("cut off"));
    }
}
