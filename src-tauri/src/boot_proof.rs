use sha2::{Digest, Sha256};
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::time::Duration;

pub fn random_secret() -> Result<[u8; 32], String> {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).map_err(|_| "Falha ao gerar chave local".to_string())?;
    Ok(bytes)
}

pub fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{:02x}", b)).collect::<Vec<_>>().join("")
}

fn proof(secret: &[u8; 32], pid: u32, nonce: &str) -> String {
    let mut inner = [0x36u8; 64];
    let mut outer = [0x5cu8; 64];
    for (i, b) in secret.iter().enumerate() {
        inner[i] ^= *b;
        outer[i] ^= *b;
    }
    let mut h = Sha256::new();
    h.update(inner);
    h.update(format!("desapega-boot-v1:{}:{}", pid, nonce).as_bytes());
    let digest = h.finalize();
    let mut h = Sha256::new();
    h.update(outer);
    h.update(digest);
    hex(&h.finalize())
}

pub fn verify_server(addr: SocketAddr, secret: &[u8; 32], pid: u32) -> bool {
    let nonce = match random_secret() { Ok(v) => hex(&v), Err(_) => return false };
    let timeout = Duration::from_millis(500);
    let mut stream = match TcpStream::connect_timeout(&addr, timeout) { Ok(s) => s, Err(_) => return false };
    if stream.set_read_timeout(Some(timeout)).is_err() || stream.set_write_timeout(Some(timeout)).is_err() { return false; }
    let request = format!("GET /__desapega_boot?nonce={} HTTP/1.0\r\nHost: {}\r\nConnection: close\r\n\r\n", nonce, addr);
    if stream.write_all(request.as_bytes()).is_err() { return false; }
    let mut response = Vec::new();
    if stream.take(4096).read_to_end(&mut response).is_err() { return false; }
    let response = match std::str::from_utf8(&response) { Ok(s) => s, Err(_) => return false };
    let (headers, body) = match response.split_once("\r\n\r\n") { Some(v) => v, None => return false };
    let status = headers.lines().next().unwrap_or("");
    (status.starts_with("HTTP/1.0 200 ") || status.starts_with("HTTP/1.1 200 ")) && body == proof(secret, pid, &nonce)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn proof_binds_pid_and_nonce() {
        let key = [0xabu8; 32];
        let nonce = "cd".repeat(32);
        let value = proof(&key, 123, &nonce);
        assert_eq!(value.len(), 64);
        assert_ne!(value, proof(&key, 124, &nonce));
        assert_ne!(value, proof(&key, 123, &"ef".repeat(32)));
    }
}
