# C2-Remote-Administration-Software
# C2 Remote Administration Software

A modular Command & Control (C2) and remote administration lab framework designed to study persistent client-server transport, session routing, and operator-assisted administration in isolated Windows 10 environments.

> **Authorized Lab & Scope Notice:** Built strictly for authorized security research, red-team labs, defensive telemetry testing, and educational experimentation on systems you own or have explicit written permission to test.

---

## Architecture Overview

The repository is organized around a three-part split:

* **Operator Backend (`server.js`)** — Node.js service handling session coordination, WebSocket/API routing, and operator-side state.
* **Agent / Service Component (`server.py`)** — Python client/service component responsible for connection handling, telemetry/command exchange, and lab execution flows.
* **Control Dashboard (`frontend.html`)** — Browser-based operator interface for monitoring active sessions and dispatching commands.

---

## Repository Layout

```text
.
├── frontend.html     # Operator control dashboard UI
├── server.js         # Node.js backend / signaling & session layer
├── server.py         # Python agent / lab service module
├── .gitattributes    # Git line-ending and diff rules
└── README.md         # Project documentation
