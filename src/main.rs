//! Runs the click counter app, serving its embedded web frontend.
//!
//! The server listens on the address given by the `HOST` and `PORT`
//! environment variables, defaulting to `127.0.0.1` and `3000`.

use std::{env, io};

#[tokio::main]
async fn main() -> io::Result<()> {
    let host = env::var("HOST").unwrap_or_else(|_| "127.0.0.1".to_owned());
    let port = match env::var("PORT") {
        Ok(port) => port
            .parse::<u16>()
            .map_err(|err| io::Error::other(format!("invalid PORT {port:?}: {err}")))?,
        Err(_) => 3000,
    };

    let listener = tokio::net::TcpListener::bind((host.as_str(), port)).await?;
    println!("Server listening at http://{}", listener.local_addr()?);
    axum::serve(listener, counter::router()).await
}
