import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import "leaflet/dist/leaflet.css";
import "./styles.css";
import App from "./App";
import { AuthProvider } from "./auth";
import { UnreadProvider } from "./unread";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <UnreadProvider>
          <App />
        </UnreadProvider>
      </AuthProvider>
    </BrowserRouter>
  </React.StrictMode>,
);

// Установка как приложение (PWA): service worker кэширует оболочку приложения
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  });
}
