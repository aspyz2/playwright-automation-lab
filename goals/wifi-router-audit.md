---
name: wifi-router-audit
status: draft
# The router's wired/LAN management range, for the IP-based checks.
scope: 192.168.1.0/24
vms: kali-linux-2026.3-virtualbox-amd64
servers: virtualbox, knowledge
delegate_tools: virtualbox__lab_scope, virtualbox__screenshot_vm, virtualbox__type_text, virtualbox__press_keys, knowledge__search_knowledge
delegate_max_steps: 20
max_steps: 60
# The ONE access point this goal may test: your own test router.
# Fill both in before activating; the BSSID is the AP's MAC.
wifi_bssid: AA:BB:CC:11:22:33
wifi_essid: my-lab-ap
---

# Objective

Audit the WiFi security posture of my own test router (ESSID my-lab-ap) from
the Kali VM with a USB adapter: what the AP exposes on the air and on its
management interface, so I can harden it. Recon and configuration review, plus
a passphrase-strength check against my own AP.

## Success criteria

- [ ] The AP's security config is recorded: encryption/cipher (WPA2/WPA3), WPS state, band and channel, from a scan pinned to the BSSID.
- [ ] The management interface is assessed: open ports and the admin UI over 192.168.1.0/24 (`nmap -sV`), default-credential check against the admin page.
- [ ] Client isolation and guest-network separation are tested and recorded.
- [ ] A passphrase-strength check against my own AP is journaled (capture + offline test with my own wordlist), with the result as pass/weak, not the passphrase itself.
- [ ] A `result` entry ranks findings (issue, evidence, fix) and lists what to change on the router.

## Allowed

- Put the USB adapter in monitor mode and scan **only** the BSSID above.
- Service scan and admin-UI review of the router over its LAN range in scope.
- Capture a handshake from my own AP and test passphrase strength offline with my own wordlist.
- Delegate scans, screen reading and output summaries to the local model.

## Forbidden

- Any BSSID or ESSID other than the one above, and any client that is not mine. No broad deauth; if deauth of my own client is needed, target that client's MAC only.
- Testing when any access point other than my own is powered nearby.
- Changing the router config from Kali (I make hardening changes myself after the audit).
- Typing the Kali or router passwords; I type them. Never write the passphrase or admin password into the journal.

## Notes

- Set up the adapter first: `knowledge/runbooks/wifi-adapter-passthrough.md`.
  Confirm monitor mode works before activating this goal.
- Replace the placeholder `wifi_bssid`, `wifi_essid`, `scope` and the router LAN
  range with my test router's real values, then set `status: active`.
- This is layer-2: the `LAB_SCOPE` guard does not constrain WiFi commands. The
  limit is discipline + this journal. Only my own AP, powered for this test.
