---
kind: runbook
title: Pass a USB WiFi adapter into the Kali VM for WiFi testing
area: vm
vm: kali-linux-2026.3-virtualbox-amd64
status: draft
---

## Symptom

You want Kali to scan and test your own WiFi router, but a VM has no WiFi: the
internal laptop card is not visible, and a bridged adapter looks like plain
Ethernet (no SSID, no monitor mode).

## Cause

WiFi radio features (scan, monitor mode, injection) need the real USB adapter
handed to the guest over USB passthrough. That needs the VirtualBox Extension
Pack and a USB filter, plus a chipset that supports monitor mode
(e.g. Atheros AR9271, Ralink RT3070/RT5370, Realtek RTL8812AU).

## Steps

Host-side steps change VirtualBox config; run them yourself with the VM powered
off. Paths are Windows.

1. Install the Extension Pack matching your VirtualBox version (one-time), from
   the GUI (File - Tools - Extension Pack Manager) or:
   `& "C:\Program Files\Oracle\VirtualBox\VBoxManage.exe" extpack install <path-to>.vbox-extpack`
2. Find the adapter's vendor/product id with the VM off and the adapter plugged in:
   `& "C:\Program Files\Oracle\VirtualBox\VBoxManage.exe" list usbhost`
   Note `VendorId`, `ProductId` and the `Manufacturer`/`Product` strings.
3. Add a USB filter so that adapter attaches to Kali automatically:
   `& "C:\Program Files\Oracle\VirtualBox\VBoxManage.exe" usbfilter add 0 --target "kali-linux-2026.3-virtualbox-amd64" --name "wifi" --vendorid <VID> --productid <PID>`
4. Keep the lab network as set in `lab-network-isolation.md`: `--nic1` host-only
   (or `none`). The WiFi adapter is separate from the VM's NICs.
5. Boot Kali (via the VirtualBox GUI or the `start_vm` MCP tool). Log in
   yourself.

### Verify inside Kali (read-only; confirm before activating a goal)

6. The adapter is present: `lsusb` lists it, and `ip link` shows a `wlan*`
   interface.
7. The driver reports monitor mode: `iw list | grep -A8 "Supported interface modes"`
   includes `monitor`.
8. Enable monitor mode and confirm: `sudo airmon-ng start wlan0`, then `iw dev`
   shows the interface in type `monitor`.
9. A scan sees your own AP's BSSID (from the goal file). Stop the scan once you
   have confirmed it.

Only after steps 6-9 pass, set the WiFi goal's `status: active`.

## Do not

- Pass through the adapter your host uses for its own internet, if it is the
  same device.
- Leave monitor mode on when you are done: `sudo airmon-ng stop wlan0mon`.
- Scan or capture with any AP other than your own powered nearby; the radio
  hears all of them and software cannot limit that.
