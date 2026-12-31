# Disclaimer & Responsible Use Policy

## 1. Educational & Authorized Research Purpose Only

This repository (`C2-Remote-Administration-Software`) is developed and published **strictly for educational purposes, defensive security research, and authorized red-team lab experimentation**. Its primary goal is to help students, security researchers, and system administrators understand client-server transport protocols, WebSocket persistence, and endpoint telemetry in controlled environments.

## 2. Explicit Authorization Required

You may **only** deploy, execute, or test this software on systems, virtual machines, and networks that:

* You personally own, OR
* You have received **explicit, prior written authorization** from the legal owner to test.

## 3. Prohibited Use

Any unauthorized access, remote administration, reconnaissance, data exfiltration, or disruption of third-party systems or networks is strictly prohibited and may violate local, national, and international laws (including computer misuse and cybercrime statutes).

## 4. Limitation of Liability

By downloading, viewing, modifying, or running this codebase, you agree that:

* You assume **full legal and ethical responsibility** for all actions taken using this software.
* The author assumes **no liability** for any direct, indirect, incidental, or consequential damages, data loss, legal penalties, or system compromises resulting from the misuse or improper deployment of this project.

## 5. Safe Deployment Guidelines

* Always run testing inside isolated virtual machines (VMs) or air-gapped lab networks.
* Never hardcode live tunnel URLs, production credentials, or personally identifiable network artifacts into public commits.
* Ensure all temporary tunnels, listeners, and test agents are shut down immediately after completing your lab session.