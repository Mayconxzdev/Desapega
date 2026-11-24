use std::time::{Duration, Instant};

// Uses monotonic time for stall decisions; wall clock changes cannot cause a restart.
pub struct HeartbeatMonitor {
    last_sequence: Option<u64>,
    last_progress: Instant,
    timeout: Duration,
}

impl HeartbeatMonitor {
    pub fn new(now: Instant, timeout: Duration) -> Self {
        Self { last_sequence: None, last_progress: now, timeout }
    }

    pub fn observe(&mut self, sequence: Option<u64>, now: Instant) -> bool {
        if let Some(sequence) = sequence {
            if self.last_sequence != Some(sequence) {
                self.last_sequence = Some(sequence);
                self.last_progress = now;
            }
        }
        now.saturating_duration_since(self.last_progress) >= self.timeout
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stale_or_missing_heartbeat_becomes_unhealthy() {
        let now = Instant::now();
        let mut monitor = HeartbeatMonitor::new(now, Duration::from_secs(10));
        assert!(!monitor.observe(None, now + Duration::from_secs(5)));
        assert!(monitor.observe(None, now + Duration::from_secs(10)));
    }

    #[test]
    fn changed_sequence_resets_stall_window() {
        let now = Instant::now();
        let mut monitor = HeartbeatMonitor::new(now, Duration::from_secs(10));
        assert!(!monitor.observe(Some(1), now));
        assert!(!monitor.observe(Some(2), now + Duration::from_secs(9)));
        assert!(!monitor.observe(Some(2), now + Duration::from_secs(18)));
        assert!(monitor.observe(Some(2), now + Duration::from_secs(19)));
    }
}
