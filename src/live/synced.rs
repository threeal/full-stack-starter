//! Values that the server owns and syncs whole to every subscribed client.

use std::pin::Pin;

use futures_util::{Stream, StreamExt};
use serde::Serialize;
use serde_json::Value;
use tokio::sync::watch;
use tokio_stream::wrappers::WatchStream;

/// A value that the server owns and syncs whole to every subscribed client.
pub struct Synced<T> {
    /// The channel holding the current value.
    sender: watch::Sender<T>,
}

impl<T: Clone + Serialize + Send + Sync + 'static> Synced<T> {
    /// Creates a synced object holding `value`.
    #[must_use]
    pub fn new(value: T) -> Self {
        Self {
            sender: watch::Sender::new(value),
        }
    }

    /// Changes the value with `modify` and syncs it.
    pub fn modify(&self, modify: impl FnOnce(&mut T)) {
        self.sender.send_modify(modify);
    }

    /// Returns the updates of this object, starting from its current value.
    ///
    /// A subscriber that falls behind skips straight to the latest value.
    pub fn subscribe(&self) -> Updates {
        Box::pin(WatchStream::new(self.sender.subscribe()).map(|value| {
            serde_json::to_value(value).expect("synced value should serialize to JSON")
        }))
    }
}

/// The updates of a synced object, starting from its current value, each its
/// whole value serialized to JSON.
pub type Updates = Pin<Box<dyn Stream<Item = Value> + Send>>;

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[tokio::test]
    async fn update_from_current_value() {
        let synced = Synced::new(1);
        let mut updates = synced.subscribe();
        assert_eq!(updates.next().await, Some(json!(1)));
        synced.modify(|value| *value += 1);
        assert_eq!(updates.next().await, Some(json!(2)));
    }

    #[tokio::test]
    async fn skip_to_latest_value() {
        let synced = Synced::new(1);
        let mut updates = synced.subscribe();
        assert_eq!(updates.next().await, Some(json!(1)));
        synced.modify(|value| *value += 1);
        synced.modify(|value| *value += 1);
        assert_eq!(updates.next().await, Some(json!(3)));
    }
}
