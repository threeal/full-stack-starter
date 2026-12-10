//! The WebSocket transport, carrying a session's messages as JSON text
//! messages.

use std::sync::Arc;

use axum::extract::State;
use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::http::{HeaderMap, StatusCode, Uri, header};
use axum::response::{IntoResponse, Response};

use super::protocol::ServerMessage;
use super::service::Service;
use super::session::Session;

/// Something that a connection has to handle next.
enum Event {
    /// A message from the client, or `None` or an error once it's gone.
    Message(Option<Result<Message, axum::Error>>),
    /// A sync of a subscribed object's new value.
    Sync(ServerMessage),
}

/// Upgrades a request to a WebSocket connection that serves `service`, or
/// refuses it with 403 Forbidden if it comes from a page on another origin.
///
/// Browsers don't apply CORS to WebSocket connections, so without this check
/// any website could connect from a user's browser, carrying that user's
/// cookies.
pub async fn upgrade<S: Service>(
    State(service): State<Arc<S>>,
    headers: HeaderMap,
    request: WebSocketUpgrade,
) -> Response {
    if !is_same_origin(&headers) {
        return StatusCode::FORBIDDEN.into_response();
    }
    request.on_upgrade(move |socket| serve(socket, Session::new(service)))
}

/// Returns whether a request with `headers` comes from a page on the server's
/// own origin, judged by its `Origin` matching its `Host`.
///
/// A request without `Origin` comes from a client that isn't a browser, which
/// can't carry a user's cookies without the user's knowledge, so it passes.
fn is_same_origin(headers: &HeaderMap) -> bool {
    let Some(origin) = headers.get(header::ORIGIN) else {
        return true;
    };
    let authority = origin
        .to_str()
        .ok()
        .and_then(|origin| origin.parse::<Uri>().ok())
        .and_then(|uri| uri.into_parts().authority);
    let host = headers
        .get(header::HOST)
        .and_then(|host| host.to_str().ok());
    matches!((authority, host), (Some(authority), Some(host)) if authority == host)
}

/// Carries `session`'s messages over `socket` until the client disconnects or
/// sends a message that isn't valid.
async fn serve(mut socket: WebSocket, mut session: Session) {
    loop {
        let event = tokio::select! {
            message = socket.recv() => Event::Message(message),
            Some(sync) = session.next_sync() => Event::Sync(sync),
        };
        let replies = match event {
            Event::Message(Some(Ok(Message::Text(text)))) => match serde_json::from_str(&text) {
                Ok(message) => session.receive(message).await,
                Err(_) => break,
            },
            Event::Message(Some(Ok(_))) => continue,
            Event::Message(_) => break,
            Event::Sync(sync) => vec![sync],
        };
        for reply in &replies {
            socket.send(encode(reply)).await.ok();
        }
    }
}

/// Encodes `message` as a WebSocket text message.
fn encode(message: &ServerMessage) -> Message {
    let text = serde_json::to_string(message).expect("server message should serialize to JSON");
    Message::Text(text.into())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::live::testing::{Client, Fake};
    use axum::Router;
    use axum::http::HeaderValue;
    use axum::routing::get;
    use serde_json::json;
    use tokio_tungstenite::tungstenite;

    fn router() -> Router {
        Router::new()
            .route("/", get(upgrade::<Fake>))
            .with_state(Arc::new(Fake::default()))
    }

    async fn connect() -> Client {
        Client::connect(router(), "/").await
    }

    fn headers(origin: &'static str, host: Option<&'static str>) -> HeaderMap {
        let mut headers = HeaderMap::new();
        headers.insert(header::ORIGIN, HeaderValue::from_static(origin));
        if let Some(host) = host {
            headers.insert(header::HOST, HeaderValue::from_static(host));
        }
        headers
    }

    #[tokio::test]
    async fn refuse_upgrade_from_other_origin() {
        let error = Client::try_connect(router(), "/", Some("http://example.com"))
            .await
            .err()
            .unwrap();
        assert!(
            matches!(*error, tungstenite::Error::Http(ref response) if response.status() == 403)
        );
    }

    #[test]
    fn accept_same_origin() {
        let headers = headers("http://Localhost:3000", Some("localhost:3000"));
        assert!(is_same_origin(&headers));
    }

    #[test]
    fn reject_other_origin() {
        let headers = headers("https://example.com", Some("localhost:3000"));
        assert!(!is_same_origin(&headers));
    }

    #[test]
    fn reject_origin_without_host() {
        assert!(!is_same_origin(&headers("http://localhost:3000", None)));
    }

    #[test]
    fn reject_opaque_origin() {
        assert!(!is_same_origin(&headers("null", Some("localhost:3000"))));
    }

    #[tokio::test]
    async fn exchange_messages_as_json() {
        let mut client = connect().await;
        client
            .send(&json!({"type": "subscribe", "key": "value"}))
            .await;
        let sync = json!({"type": "sync", "key": "value", "version": 0, "value": 0});
        assert_eq!(client.receive().await, sync);
        let call = json!({"type": "call", "id": 1, "method": "increment", "params": [1]});
        client.send(&call).await;
        let sync = json!({"type": "sync", "key": "value", "version": 1, "value": 1});
        assert_eq!(client.receive().await, sync);
        let result = json!({"type": "result", "id": 1, "value": [1]});
        assert_eq!(client.receive().await, result);
    }

    #[tokio::test]
    async fn ignore_non_text_message() {
        let mut client = connect().await;
        let binary = tungstenite::Message::Binary(vec![1, 2, 3].into());
        client.send_raw(binary).await;
        client
            .send(&json!({"type": "call", "id": 1, "method": "fail"}))
            .await;
        let error = json!({
            "type": "error",
            "id": 1,
            "code": "failed",
            "message": "the call failed",
        });
        assert_eq!(client.receive().await, error);
    }

    #[tokio::test]
    async fn disconnect_on_invalid_message() {
        let mut client = connect().await;
        client
            .send_raw(tungstenite::Message::Text("nope".into()))
            .await;
        assert!(client.is_closed().await);
    }

    #[tokio::test]
    async fn stop_serving_on_client_close() {
        connect().await.close().await;
    }
}
