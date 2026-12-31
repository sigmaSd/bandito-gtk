# Global subnet exclusions (development integration)

In **Limit for all apps**, enable **Private IPv4 networks** to exempt
10.0.0.0/8, 172.16.0.0/12 and 192.168.0.0/16. Enter additional IPv4 or IPv6
CIDRs separated by spaces or commas, then select **Apply exclusions**. Host bits
are masked and duplicates removed. The combined list may contain at most 256
distinct networks. A /0 excludes an entire address family.

Only global upload/download limits are bypassed. Per-app limits and traffic
accounting still apply. Exclusions default to off and are remembered separately
from the Remember limit and Restore limits on start options: they are network
preferences, not active limits. Clear the checkbox and custom field, then Apply
to remove exclusions. Removing rate limits does not delete this preference.

The backend checks the ready event for the exclude_subnets feature (not a
version string) and uses a unique request_id with a five-second timeout. Only
confirmed updates are saved. A rejected or timed-out update does not overwrite
saved settings; a timeout does not prove the helper rejected it. Apply again to
resynchronize. Saved exclusions are restored before saved global limits. If
restoration fails or is unsupported, ordinary rate limits remain usable and the
global panel displays a warning; do not assume saved exceptions are active.
Older helpers never receive the new command.

Demo mode models exempt and non-exempt connection shares (Syncthing has
simulated private IPv4 and IPv6 peers). Named simulated remote hosts use
198.51.100.1 for matching; no DNS or real network traffic is needed.

This development branch deliberately does not change release versions, helper
download pins, packaging or permissions. Real testing requires a trusted locally
built Netleash with the feature (commit b57eb49). The existing NETLEASH override
can use an explicitly selected local binary; do not elevate an untrusted or
writable binary. Demo is the first test, with isolated XDG_CONFIG_HOME. No
dependencies are added.

## Editor feedback (step 8)

The editor distinguishes the draft, the saved preference and the last
acknowledged active list. Apply is disabled for equivalent CIDRs (including
different order, duplicate entries and host bits), invalid input, and while
waiting. Changing the private IPv4 switch is a real preference change.
Validation errors stay next to the field until corrected. Switching panels or
updating live rates does not discard a draft or an error.

The active count is the number of distinct normalized prefixes acknowledged by
the helper, including the private IPv4 presets. Overlapping prefixes are counted
separately, but exact duplicates are counted once. An explicit empty replacement
is acknowledged at startup as well. A correlated rejection keeps the previously
confirmed count. A timeout, send failure or disconnect means the active list is
unknown, not necessarily unchanged. The saved preference is not overwritten;
Apply again is available even for an unchanged valid draft until a new
acknowledgement arrives. A late reply cannot confirm a different update. Older
helpers display an unavailable count.

The total graph and app rates still count excluded traffic. Unidentified traffic
is also included in the interface total, and measurement intervals and protocol
overhead can cause differences. A global cap applies to non-excluded traffic
subject to shaping, not the displayed interface total. Per-app caps are
unchanged.

For isolated demo verification, change the private-network switch and check
dirty state, try an invalid CIDR, correct it, switch to an app and back, apply
and check the active count, then clear the list and restart. Demo replies
immediately; timeout and late replies are exercised by automated tests, not
simulated by the demo UI. For step 8 rollback, restore only its four modified
files and remove its two new model files, before making unrelated edits. The
step 6 settings format remains unchanged.

## Verification

Run Deno formatting for src/ and this document, lint, frozen type checking and
the existing tests plus the subnet tests. In demo, verify that private and
custom CIDRs can be applied, invalid inputs are not saved, the saved
configuration survives restart, and per-app limits still cap the full app. Test
real throughput only after the demo and review of the helper binary.

## Rollback

Before committing, restore the modified tracked files and remove only the new
source/test/documentation files created by step 6 (see the patch script
--list-files). Do not discard other work. Older Bandito versions ignore the new
settings field; if they save settings it may be removed. The demo config is
separate and can be discarded after testing.
