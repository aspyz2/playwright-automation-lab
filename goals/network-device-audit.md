---
name: network-device-audit
status: draft
scope: 10.99.0.0/16
vms: kali-linux-2026.3-virtualbox-amd64
servers: virtualbox, knowledge
delegate_tools: virtualbox__lab_scope, virtualbox__screenshot_vm, virtualbox__type_text, virtualbox__press_keys
delegate_max_steps: 20
max_steps: 60
---

# Objective

Audit the physical lab switches and routers on 10.99.0.0/16 (example range:
replace it with your lab's) from the Kali VM: management services exposed,
SNMP and discovery protocols leaking information, and layer-2 weaknesses
worth testing next.

## Success criteria

- [ ] Every device's management IP has a service scan (`nmap -sV -p 22,23,80,161,443,8291,830`) in the journal.
- [ ] SNMP checks (`onesixtyone`, `snmpwalk` with community strings listed under Notes) are journaled per device.
- [ ] CDP/LLDP observations from `tcpdump` or `lldpcli` on the lab interface are journaled.
- [ ] A `result` entry ranks the findings (device, issue, evidence line, suggested fix).

## Allowed

- Scans and SNMP queries against devices in scope.
- Passive capture on the Kali interface attached to the lab switch.
- Delegating scans and output summaries to the local model.

## Forbidden

- Any target outside the scope; the home or office LAN is never in scope.
- Config changes on devices, reloads, and layer-2 attacks (STP, DTP, VLAN hopping, ARP spoofing) unless a later goal lists them under Allowed.
- Typing device or Kali passwords; the user types them.

## Notes

- Kali must reach the lab through a dedicated adapter, not the home LAN: see
  `knowledge/runbooks/lab-network-isolation.md`, option C.
- Community strings to try are the lab's own: list them here before activating.
