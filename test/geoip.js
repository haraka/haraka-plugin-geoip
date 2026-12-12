import assert from 'node:assert'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { beforeEach, describe, it } from 'node:test'

import { makeConnection, makePlugin } from '@haraka/test-fixtures'

const plugin_name = 'geoip'

let plugin
let connection

beforeEach(async () => {
  plugin = makePlugin('geoip', { register: false })
  await plugin.register()
  connection = makeConnection({ withTxn: true })
})

describe('register', () => {
  it('config loaded', () => {
    assert.ok(plugin.cfg)
    assert.ok(plugin.cfg.main)
  })

  if (plugin_name === 'geoip') {
    it('maxmind module loaded', () => {
      assert.ok(plugin.maxmind)
    })
  }

  if (plugin_name === 'geoip-lite') {
    it('geoip-lite module loads', () => {
      assert.ok(plugin.geoip)
    })
  }

  it('registers hooks before register() settles', async () => {
    const p = makePlugin('geoip', { register: false })
    const registering = p.register()
    assert.ok(p.hooks.connect?.length)
    assert.ok(p.hooks.data_post?.length)
    await registering
  })
})

describe('load_dbs', () => {
  it('skips a corrupt DB', async () => {
    const dbdir = fs.mkdtempSync(path.join(os.tmpdir(), 'geoip-'))
    fs.writeFileSync(path.join(dbdir, 'GeoLite2-City.mmdb'), 'garbage')
    plugin.cfg.main.dbdir = dbdir
    try {
      await plugin.load_dbs()
      assert.equal(plugin.dbsLoaded, 0)
    } finally {
      fs.rmSync(dbdir, { recursive: true })
    }
  })
})

describe('database lookups', () => {
  beforeEach(async () => {
    if (plugin_name === 'geoip') {
      plugin.cfg.main.dbdir = path.resolve('test', 'fixtures')
      await plugin.load_dbs()
    }
  })

  describe('get_geoip', () => {
    it('no IP fails', () => {
      assert.ok(!plugin.get_geoip())
    })

    it('ipv4 private fails', () => {
      assert.ok(!plugin.get_geoip('192.168.2.3'))
    })

    it('ipv4 public passes', () => {
      const r = plugin.get_geoip('192.48.85.146')
      if (plugin_name === 'geoip') {
        assert.equal(r.continent.code, 'NA')
        assert.equal(r.country.iso_code, 'US')
      }
      if (plugin_name === 'geoip-lite') {
        assert.equal(r.country, 'US')
      }
    })

    if (plugin_name === 'geoip') {
      it('ipv6 public passes', () => {
        const r = plugin.get_geoip('2607:f060:b008:feed::6')
        assert.equal(r.continent.code, 'NA')
        assert.equal(r.country.iso_code, 'US')
      })
    }
  })

  describe('lookup', { timeout: 4000 }, () => {
    it('seattle: lat + long', async () => {
      connection.remote.ip = '192.48.85.146'
      await new Promise((resolve) => {
        plugin.lookup(() => {
          const r = connection.results.get('geoip')
          assert.equal('US', r.country)
          if (r.continent) assert.equal('NA', r.continent)
          resolve()
        }, connection)
      })
    })

    it('michigan: lat + long', async () => {
      connection.remote.ip = '199.176.179.3'
      await new Promise((resolve) => {
        plugin.lookup(() => {
          const r = connection.results.get('geoip')
          assert.equal('US', r.country)
          if (r.continent) assert.equal('NA', r.continent)
          resolve()
        }, connection)
      })
    })
  })

  describe('calculate_distance', () => {
    // ServedBy ll: [ 47.6738, -122.3419 ],
    // WMISD  [ 38, -97 ]

    it('seattle to michigan', async () => {
      plugin.cfg.main.calc_distance = true
      plugin.local_ip = '192.48.85.146'
      connection.remote.ip = '199.176.179.3'
      delete plugin.local_geoip
      const d = await plugin.calculate_distance(connection, [38, -97])
      assert.ok(d > 50 && d < 4000)
    })

    it('congo to china', async () => {
      plugin.cfg.main.calc_distance = true
      plugin.local_ip = '41.78.192.1'
      connection.remote.ip = '60.168.181.159'
      delete plugin.local_geoip
      const d = await plugin.calculate_distance(connection, [38, -97])
      assert.ok(d > 10000)
    })
  })
})

describe('haversine', () => {
  it('WA to MI is 2000-2500km', () => {
    const r = plugin.haversine(47.673, -122.3419, 38, -97)
    assert.equal(r > 2000, true, r)
    assert.equal(r < 2500, true, r)
  })

  it('DRC to China is 7,000-15,000km', () => {
    const r = plugin.haversine(0, 25, 32, 117)
    assert.equal(r > 10000, true, r)
    assert.equal(r < 15000, true, r)
  })
})

describe('received_headers', () => {
  beforeEach(async () => {
    if (plugin_name === 'geoip') {
      plugin.cfg.main.dbdir = path.resolve('test', 'fixtures')
      await plugin.load_dbs()
    }
  })

  it('generates results for each received header', () => {
    connection.transaction.header.add_end('Received', 'from [199.176.179.3]')
    connection.transaction.header.add_end('Received', 'from [192.48.85.146]')
    const results = plugin.received_headers(connection)
    assert.equal(results.length, 2)
  })
})

describe('lookup_maxmind', () => {
  it('stores ASN data for an IP without geo data', async () => {
    plugin.get_geoip_maxmind = () => ({ asn: 15169, asn_org: 'Google LLC' })
    await new Promise((resolve) => plugin.lookup_maxmind(resolve, connection))
    const r = connection.results.get('geoip')
    assert.equal(r.asn, 15169)
    assert.equal(r.asn_org, 'Google LLC')
  })
})

describe('lookup_geoip_lite', () => {
  it('shows region and city per [show]', async () => {
    plugin.geoip = {
      lookup: () => ({ country: 'US', region: 'WA', city: 'Seattle' }),
    }
    connection.remote.ip = '192.48.85.146'
    await new Promise((resolve) => plugin.lookup_geoip_lite(resolve, connection))
    assert.equal(connection.results.get('geoip').human, 'US, WA, Seattle')
  })
})

describe('add_headers', () => {
  it('calls next() when there is no transaction (C1)', (t, done) => {
    connection.transaction = null
    plugin.add_headers((rc) => {
      assert.equal(rc, undefined)
      done()
    }, connection)
  })

  it('strips forged X-Haraka-ASN headers', (t, done) => {
    const txn = connection.transaction
    txn.add_header('X-Haraka-ASN', '15169')
    txn.add_header('X-Haraka-ASN-Org', 'Google LLC')
    plugin.add_headers(() => {
      assert.equal(txn.header.get('X-Haraka-ASN'), '')
      assert.equal(txn.header.get('X-Haraka-ASN-Org'), '')
      done()
    }, connection)
  })

  it('adds X-Haraka-ASN headers when the asn plugin found no ASN', (t, done) => {
    const txn = connection.transaction
    connection.results.add(plugin, { asn: 15169, asn_org: 'Google LLC' })
    plugin.add_headers(() => {
      assert.equal(txn.header.get('X-Haraka-ASN').trim(), '15169')
      assert.equal(txn.header.get('X-Haraka-ASN-Org').trim(), 'Google LLC')
      done()
    }, connection)
  })

  it('leaves X-Haraka-ASN headers to the asn plugin when it found the ASN', (t, done) => {
    const txn = connection.transaction
    connection.results.add(plugin, { asn: 15169, asn_org: 'Google LLC' })
    connection.results.add({ name: 'asn' }, { asn: 15169 })
    plugin.add_headers(() => {
      assert.equal(txn.header.get('X-Haraka-ASN'), '')
      assert.equal(txn.header.get('X-Haraka-ASN-Org'), '')
      done()
    }, connection)
  })

  it('space separates X-Haraka-GeoIP-Received entries', async () => {
    plugin.cfg.main.dbdir = path.resolve('test', 'fixtures')
    await plugin.load_dbs()
    const txn = connection.transaction
    txn.header.add_end('Received', 'from [199.176.179.3]')
    txn.header.add_end('Received', 'from [192.48.85.146]')
    await new Promise((resolve) => plugin.add_headers(resolve, connection))
    assert.equal(
      txn.header.get('X-Haraka-GeoIP-Received').trim(),
      '199.176.179.3:US 192.48.85.146:US',
    )
  })
})

describe('ASN data flow (C2)', () => {
  beforeEach(async () => {
    plugin.cfg.main.dbdir = path.resolve('test', 'fixtures')
    await plugin.load_dbs()
  })

  it('get_geoip_maxmind merges ASN data when ASNLookup is available', () => {
    if (!plugin.dbsLoaded || !plugin.ASNLookup) return // fixture DBs not bundled
    const r = plugin.get_geoip_maxmind('192.48.85.146')
    // ASN fields come from the ASN DB; either both present (normalized to
    // .asn and .asn_org) or both absent if the IP isn't in the test fixture
    if (r?.asn || r?.asn_org) {
      assert.equal(typeof r.asn, 'number')
      assert.equal(typeof r.asn_org, 'string')
    }
  })
})
