---
kind: runbook
title: Isolate the security lab network
area: vm
vm: kali-linux-2026.3-virtualbox-amd64
status: draft
---

## Symptom

You want Kali to attack lab targets (vulnerable VMs, your own switches and
routers) without any path to the home LAN or the internet.

## Cause

Kali's default adapter is NAT: it reaches the internet and, through the host,
possibly the home LAN. The `LAB_SCOPE` check in `type_text` is only a guard
rail; the network has to be isolated too.

## Steps

Run the `VBoxManage` commands yourself (they change VirtualBox configuration).
Power the VM off first.

### A. Host-only network (Kali + target VMs on this PC)

1. Create or reuse a host-only network and note its range (default
   `192.168.56.0/24`):
   `VBoxManage list hostonlyifs` or, if empty, `VBoxManage hostonlyif create`.
2. Attach Kali to it: `VBoxManage modifyvm "kali-linux-2026.3-virtualbox-amd64" --nic1 hostonly --hostonlyadapter1 "<adapter name>"`.
3. Import the vulnerable target (e.g. Metasploitable 2) and attach it the same way.
4. `.env`: `LAB_SCOPE=192.168.56.0/24` and add the target to `VBOX_ALLOWED_VMS` only if the agent must start it.
5. Check from Kali: `ip a` shows a 192.168.56.x address and `ping -c1 1.1.1.1` fails.

Note: the host itself has an address on this network (often .1). Exclude it
from goals if it should not be scanned, e.g. scope `192.168.56.100/30`.

### B. Internal network (VMs only, the host cannot see them)

`--nic1 intnet --intnet1 seclab` on every lab VM; run a DHCP server
(`VBoxManage dhcpserver add --network=seclab --server-ip=10.66.0.1 --netmask=255.255.255.0 --lower-ip=10.66.0.100 --upper-ip=10.66.0.200 --enable`) or set static IPs.

### C. Physical switches and routers

1. Use a **dedicated** host NIC (USB Ethernet works) cabled only to the lab switch.
   Disable IP on it in Windows (uncheck IPv4/IPv6 in the adapter properties) so the host does not route.
2. Bridge Kali's second adapter to it: `--nic2 bridged --bridgeadapter2 "<lab NIC name>"`; keep `--nic1` host-only or `none`.
3. `.env`: add the lab management/data ranges to `LAB_SCOPE`, e.g. `10.99.0.0/16`.
4. Check from Kali that the home router and the internet are unreachable on that interface.

## Do not

- Bridge Kali to the home Wi-Fi/LAN adapter.
- Put `0.0.0.0/0` or the home range in `LAB_SCOPE` (scopes broader than /8 are refused anyway).
- Activate a goal before the checks in step 5 / C.4 pass.
