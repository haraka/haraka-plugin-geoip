# Changelog

The format is based on [Keep a Changelog](https://keepachangelog.com/).

### Unreleased

### [2.0.3] - 2026-12-11

- fix: no X-Haraka-ASN headers when the asn plugin adds them

### [2.0.2] - 2026-12-11

- fix: stringify the numeric X-Haraka-ASN value

### [2.0.1] - 2026-12-11

- fix: register hooks before loading DBs
- fix: a corrupt DB no longer crashes Haraka
- fix: store ASN data for IPs without geo data
- fix: strip incoming X-Haraka-ASN* headers
- fix: space separate GeoIP-Received entries
- fix(lite): honor [show] city and region
- fix(lite): read country from geoip-lite results
- fix(lite): no crash on an unknown Received IP
- chore: drop cache maxAge, ignored by maxmind 5
- doc(README): the setting is calc_distance
- chore: add .DS_Store to .gitignore

### [2.0.0] - 2026-12-11

- change: convert to ESM, require Node 24+
- change: exports map; no deep imports
- feat: .d.ts generated from JSDoc
- dep: use the @haraka/* libraries
- dep(maxmind): bump to 5.1.1
- ci: add release workflow

### [1.1.2] - 2026-05-29

- feat: populate ASN (`asn`, `asn_org`) from GeoLite2-ASN.mmdb
- fix: `data_post` hook calls `next()` when txn is missing
- test: refactored against test-fixtures 1.7.0 (#71)
- test: add instrumentation to measure test coverage
- test: consolidated redundant beforeEach into 1 global instance
- deps(all): bump to latest

### [1.1.1] - 2025-01-26

- deps(builtins): prefix with 'node:'
- deps(all): bump to latest
- dep(eslint): upgrade to v9
- doc(CONTRIBUTORS): added
- populate [files] in package.json. Delete .npmignore.
- style: automated formatting with prettier
- index.received_header: refactor with es6

### [1.1.0] - 2024-04-02

- index: turn off watchForUpdates
- index: reset regex index to zero after each call to exec #58
- deps: bump and pin versions
- ci: add trigger to run tests on PR #60
- test: add received_header #61
- test: use async where possible
- test: remove done when superfluous

### [1.0.17] - 2022-11-14

- dep(node-maxmind): bump to 4.3.8
- ci workflow updates, #56
- ci(codeql): Add workflow for GitHub code scanning, #55

### 1.0.16 - 2022-05-22

- only use 'plugin = this' where needed
- dep(maxmind): 4.1 -> 4.3

### 1.0.15 - 2020-09-03

- revert plugin rename from #44
- update tests to make it easier to sync

### 1.0.14 - 2020-09-01

- fix connection result access since plugin rename #44
- bump maxmind version to 4.1
- wrap city & country lookups in a try

### 1.0.13 - 2020-01-28

- properly continue loop when one of database file missing

### 1.0.12 - 2019-11-10

- bump maxmind to v4
- revert exported arrow functions, they break the plugin
- include DBs and remove test conditionals that masked broken tests

### 1.0.11 - 2019-10-13

- bump maxmind version to 3.1.2
- switch tests from nodeunit to mocha

### 1.0.10 - 2019-07-16

- move from maxmind.openSync to async maxmind.open, #35

### 1.0.9 - 2019-07-09

- drop node 6 testing
- use maxmind v3

### 1.0.8 - 2018-09-03

- add missing 'c' in iso_code.
- safely access country.iso_code

### 1.0.7 - 2018-01-19

- code climate updates #25
- missing iso_code #24
- replace string concatenations with template literals #23
- add tests for latitude == 0, #22
- Fix issue with latitude == 0, #21

### 1.0.6 - 2017-10-21

- fix lookup exception #18
- eslint no-var updates #17
- replace node 4 with node 8 testing #15

### 1.0.5 - 2017-06-16

- compat with eslint 4

### 1.0.4 - 2016-02-07

- aggregate results before emitting
- README link cleanups

[1.0.16]: https://github.com/haraka/haraka-plugin-geoip/releases/tag/1.0.16
[1.0.17]: https://github.com/haraka/haraka-plugin-geoip/releases/tag/v1.0.17
[1.1.0]: https://github.com/haraka/haraka-plugin-geoip/releases/tag/v1.1.0
[1.1.1]: https://github.com/haraka/haraka-plugin-geoip/releases/tag/v1.1.1
[1.1.2]: https://github.com/haraka/haraka-plugin-geoip/releases/tag/v1.1.2
[2.0.0]: https://github.com/haraka/haraka-plugin-geoip/releases/tag/v2.0.0
[2.0.1]: https://github.com/haraka/haraka-plugin-geoip/releases/tag/v2.0.1
[2.0.2]: https://github.com/haraka/haraka-plugin-geoip/releases/tag/v2.0.2
[2.0.3]: https://github.com/haraka/haraka-plugin-geoip/releases/tag/v2.0.3
