use std::net::{IpAddr, TcpStream, ToSocketAddrs};
use std::time::{Duration, Instant};

fn validate_host(raw: &str) -> Result<&str, String> {
    let host = raw.trim();
    if host.is_empty() {
        return Err("invalid host: host must not be empty".to_string());
    }
    if host.len() > 253 {
        return Err("invalid host: exceeds maximum hostname length".to_string());
    }
    if host.parse::<IpAddr>().is_ok() {
        return Ok(host);
    }
    if host.chars().any(|c| c.is_control() || c.is_whitespace()) {
        return Err("invalid host: whitespace or control characters not allowed".to_string());
    }
    let trimmed = host.strip_suffix('.').unwrap_or(host);
    if trimmed.is_empty() || trimmed.starts_with('.') {
        return Err("invalid host: malformed hostname".to_string());
    }
    for label in trimmed.split('.') {
        if label.is_empty() || label.len() > 63 {
            return Err("invalid host: invalid hostname label".to_string());
        }
        if label.starts_with('-') || label.ends_with('-') {
            return Err("invalid host: label cannot start or end with '-'".to_string());
        }
        if !label.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-') {
            return Err("invalid host: contains disallowed characters".to_string());
        }
    }
    Ok(trimmed)
}

/// Zero-dependency TCP handshake RTT probe (avoids bundling reqwest/rustls!).
pub fn probe_tcp_rtt(host: &str, port: u16) -> Result<u64, String> {
    let valid_host = validate_host(host)?;
    if port == 0 {
        return Err("invalid port: must be between 1 and 65535".to_string());
    }
    let addr = (valid_host, port)
        .to_socket_addrs()
        .map_err(|e| format!("dns failed: {e}"))?
        .next()
        .ok_or_else(|| "no resolved address".to_string())?;

    let start = Instant::now();
    TcpStream::connect_timeout(&addr, Duration::from_millis(2000))
        .map_err(|e| format!("connect failed: {e}"))?;
    Ok(start.elapsed().as_millis() as u64)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::TcpListener;

    #[test]
    fn rejects_empty_and_invalid_hosts() {
        let invalid = [
            "",
            "   ",
            "\t\n",
            "https://example.com",
            "example.com/path",
            "example.com:443",
            "bad host.com",
            "user@example.com",
            "bad..host",
            ".example.com",
            "-example.com",
            "example-.com",
            "evil\0.com",
        ];
        for host in invalid {
            assert!(
                probe_tcp_rtt(host, 443).is_err(),
                "expected host {host:?} to be rejected"
            );
        }
        let too_long = "a".repeat(254);
        assert!(probe_tcp_rtt(&too_long, 443).is_err());
    }

    #[test]
    fn rejects_zero_port() {
        let err = probe_tcp_rtt("127.0.0.1", 0).unwrap_err();
        assert!(err.contains("port"));
    }

    #[test]
    fn validates_ipv4_ipv6_and_fqdn() {
        assert_eq!(validate_host("127.0.0.1").unwrap(), "127.0.0.1");
        assert_eq!(validate_host("::1").unwrap(), "::1");
        assert_eq!(validate_host("discord.com").unwrap(), "discord.com");
        assert_eq!(validate_host("  example.com.  ").unwrap(), "example.com");
    }

    #[test]
    fn measures_loopback_handshake_rtt() {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind loopback");
        let port = listener.local_addr().unwrap().port();
        let rtt = probe_tcp_rtt("127.0.0.1", port).expect("loopback probe succeeds");
        assert!(rtt <= 2000, "unexpected loopback RTT: {rtt}ms");
    }
}
