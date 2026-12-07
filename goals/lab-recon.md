---
name: lab-recon
status: draft
scope: 192.168.56.0/24
vms: kali-linux-2026.3-virtualbox-amd64
servers: virtualbox, knowledge
delegate_tools: virtualbox__lab_scope, virtualbox__screenshot_vm, virtualbox__type_text, virtualbox__press_keys, knowledge__search_knowledge
delegate_max_steps: 15
max_steps: 40
---

# Objective

Map the isolated lab network 192.168.56.0/24 from the Kali VM: which hosts
are up, which TCP ports and service versions they expose, and which of those
services look vulnerable, as a short report in the journal.

## Success criteria

- [ ] Host discovery output (`nmap -sn 192.168.56.0/24`) is in the journal.
- [ ] Every live host other than Kali and the VirtualBox DHCP server has a service scan (`nmap -sV`) in the journal.
- [ ] The final `result` entry lists each host with open ports, versions and suspected weaknesses, citing the scan lines.

## Allowed

- Start the Kali VM, take screenshots, type commands in a terminal and press keys.
- Read-only reconnaissance in scope: `ip a`, `nmap -sn`, `nmap -sV -T4`, `nmap --script vuln` against hosts in scope.
- Delegating scans and screen reading to the local model.

## Forbidden

- Any target outside 192.168.56.0/24 (the VirtualBox server refuses them anyway).
- Exploitation, brute force or denial of service: this goal is recon only.
- Typing the Kali password; ask the user to log in.
- Changing VM or network configuration.

## Notes

- Needs the lab network from `knowledge/runbooks/lab-network-isolation.md`
  (Kali on a host-only adapter, a vulnerable target VM on the same network).
- Set `status: active` once the network is ready.
