import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'

import * as net_utils from '@haraka/net-utils'
import maxmind from 'maxmind'

/**
 * @typedef {object} GeoResult aggregated geo data for an IP
 * @property {boolean} emit
 * @property {string} [continent]
 * @property {string} [country]
 * @property {string} [region]
 * @property {string} [city]
 * @property {[number, number]} [ll] latitude, longitude
 * @property {{ lat: number, lon: number }} [geo]
 * @property {string} [human]
 * @property {number} [asn]
 * @property {string} [asn_org]
 * @property {string} [distance] in km
 */

const plugin_name = 'geoip'

function ucFirst(string) {
  return string.charAt(0).toUpperCase() + string.slice(1)
}

export async function register() {
  this.load_geoip_ini()

  if (plugin_name === 'geoip-lite') return this.register_geolite()

  this.maxmind = maxmind
  // Haraka doesn't await register(): hooks registered after an await miss its priority sort and run last
  this.register_hook('connect', 'lookup_maxmind')
  this.register_hook('data_post', 'add_headers')
  await this.load_dbs()
}

export async function register_geolite() {
  this.register_hook('connect', 'lookup_geoip_lite')
  this.register_hook('data_post', 'add_headers')
  try {
    this.geoip = (await import('geoip-lite')).default
  } catch {
    this.logerror(`unable to load geoip-lite, try\n\n\t'npm install -g geoip-lite'\n\n`)
    return
  }

  this.loginfo('provider geoip-lite')
}

export function load_geoip_ini() {
  this.cfg = this.config.get(
    'geoip.ini',
    {
      booleans: ['-main.calc_distance', '+show.city', '+show.region'],
    },
    () => {
      this.load_geoip_ini()
    },
  )

  // legacy settings
  const m = this.cfg.main
  if (m.show_city) this.cfg.show.city = m.show_city
  if (m.show_region) this.cfg.show.region = m.show_region
}

export async function load_dbs() {
  if (!this.maxmind) return

  this.dbsLoaded = 0
  const dbdir = this.cfg.main.dbdir || '/usr/local/share/GeoIP/'

  for (const db of ['city', 'country', 'ASN']) {
    const dbPath = path.join(dbdir, `GeoLite2-${ucFirst(db)}.mmdb`)
    if (!fs.existsSync(dbPath)) {
      this.logdebug(`missing DB ${dbPath}`)
      continue
    }

    try {
      this[`${db}Lookup`] = await this.maxmind.open(dbPath, {
        // watchForUpdates causes tests to hang
        watchForUpdates: false,
        cache: { max: 1000 },
      })
    } catch (err) {
      this.logerror(`unable to load ${dbPath}: ${err.message}`)
      continue
    }
    this.logdebug(`loaded maxmind db ${dbPath}`)
    this.dbsLoaded++
  }

  this.logdebug(`loaded maxmind with ${this.dbsLoaded} DBs`)
}

/**
 * @param {any} loc a maxmind lookup result
 * @returns {[string[], GeoResult]} the locales to show, and the aggregated result
 */
export function get_locales(loc) {
  const show = []
  const agg_res = { emit: true }

  if (loc.continent && loc.continent.code && loc.continent.code !== '--') {
    agg_res.continent = loc.continent.code
    show.push(loc.continent.code)
  }

  if (loc.country && loc.country.iso_code && loc.country.iso_code !== '--') {
    agg_res.country = loc.country.iso_code
    show.push(loc.country.iso_code)
  }

  if (loc.subdivisions && loc.subdivisions[0].iso_code) {
    agg_res.region = loc.subdivisions[0].iso_code
    if (this.cfg.show.region) show.push(loc.subdivisions[0].iso_code)
  }

  if (loc.city && loc.city.names) {
    agg_res.city = loc.city.names.en
    if (this.cfg.show.city) show.push(loc.city.names.en)
  }

  if (loc.location && isFinite(loc.location.latitude)) {
    agg_res.ll = [loc.location.latitude, loc.location.longitude]
    agg_res.geo = { lat: loc.location.latitude, lon: loc.location.longitude }
  }

  return [show, agg_res]
}

/**
 * @param {(code?: number, msg?: string) => void} next
 * @param {any} connection
 */
export function lookup(next, connection) {
  if (plugin_name === 'geoip') return this.lookup_maxmind(next, connection)
  return this.lookup_geoip_lite(next, connection)
}

/**
 * @param {(code?: number, msg?: string) => void} next
 * @param {any} connection
 */
export async function lookup_geoip_lite(next, connection) {
  // geoip results look like this:
  // range: [ 3479299040, 3479299071 ],
  //    country: 'US',
  //    region: 'CA',
  //    city: 'San Francisco',
  //    ll: [37.7484, -122.4156]

  if (!this.geoip) {
    connection.logerror(this, 'geoip-lite not loaded')
    return next()
  }

  const r = this.get_geoip_lite(connection.remote.ip)
  if (!r) return next()

  connection.results.add(this, r)

  const show = []
  if (r.country && r.country !== '--') show.push(r.country)
  if (r.region && this.cfg.show.region) show.push(r.region)
  if (r.city && this.cfg.show.city) show.push(r.city)

  if (show.length === 0) return next()

  if (!this.cfg.main.calc_distance) {
    connection.results.add(this, { human: show.join(', '), emit: true })
    return next()
  }

  const distance = await this.calculate_distance(connection, r.ll)
  if (distance) show.push(`${distance}km`)
  connection.results.add(this, { human: show.join(', '), emit: true })
  next()
}

/**
 * @param {(code?: number, msg?: string) => void} next
 * @param {any} connection
 */
export async function lookup_maxmind(next, connection) {
  const loc = this.get_geoip_maxmind(connection.remote.ip)
  if (!loc) return next()

  const [show, agg_res] = this.get_locales(loc)
  if (loc.asn != null) agg_res.asn = loc.asn
  if (loc.asn_org) agg_res.asn_org = loc.asn_org
  if (show.length === 0) {
    if (agg_res.asn != null) connection.results.add(this, agg_res)
    return next()
  }

  agg_res.human = show.join(', ')

  if (!this.cfg.main.calc_distance || !loc.location) {
    connection.results.add(this, agg_res)
    return next()
  }

  const distance = await this.calculate_distance(connection, agg_res.ll)
  if (distance) {
    agg_res.distance = distance
    show.push(`${distance}km`)
    agg_res.human = show.join(', ')
  }
  connection.results.add(this, agg_res)
  next()
}

/**
 * @param {string} [ip]
 * @returns {any} the lookup result with a `human` summary, or undefined for
 *   a missing, invalid, private, or unknown IP
 */
export function get_geoip(ip) {
  switch (true) {
    case !ip:
    case !net.isIPv4(ip) && !net.isIPv6(ip):
    case net_utils.is_private_ip(ip):
      return
  }

  let res
  if (plugin_name === 'geoip') res = this.get_geoip_maxmind(ip)
  if (plugin_name === 'geoip-lite') res = this.get_geoip_lite(ip)
  if (!res) return

  const show = []

  if (plugin_name === 'geoip-lite') {
    if (res.continentCode) show.push(res.continentCode)
    const country = get_country_lite(res)
    if (country) show.push(country)
    if (res.region) show.push(res.region)
    if (res.city) show.push(res.city)
  }

  if (plugin_name === 'geoip') {
    if (res.continent && res.continent.code) show.push(res.continent.code)
    if (res.country && res.country.iso_code) show.push(res.country.iso_code)
    if (res.subdivisions && res.subdivisions[0]) show.push(res.subdivisions[0].iso_code)
    if (res.city && res.city.names) show.push(res.city.names.en)
  }

  res.human = show.join(', ')
  return res
}

/**
 * @param {string} ip
 * @returns {any}
 */
export function get_geoip_lite(ip) {
  if (!this.geoip) return
  if (!net.isIPv4(ip)) return

  const result = this.geoip.lookup(ip)
  if (result && result.ll) {
    result.latitude = result.ll[0]
    result.longitude = result.ll[1]
  }
  return result
}

/**
 * @param {string} ip
 * @returns {any} the city (or country) record, with `asn` and `asn_org` merged in
 */
export function get_geoip_maxmind(ip) {
  if (!this.maxmind) return
  if (!this.dbsLoaded) return

  let loc
  if (this.cityLookup) {
    try {
      loc = this.cityLookup.get(ip)
    } catch {}
  }

  if (!loc && this.countryLookup) {
    try {
      loc = this.countryLookup.get(ip)
    } catch {}
  }

  if (this.ASNLookup) {
    try {
      const asn = this.ASNLookup.get(ip)
      if (asn) {
        loc = loc || {}
        if (asn.autonomous_system_number != null) {
          loc.asn = asn.autonomous_system_number
        }
        if (asn.autonomous_system_organization) {
          loc.asn_org = asn.autonomous_system_organization
        }
      }
    } catch {}
  }

  return loc
}

/**
 * @param {(code?: number, msg?: string) => void} next
 * @param {any} connection
 */
export function add_headers(next, connection) {
  const txn = connection.transaction
  if (!txn) return next()

  txn.remove_header('X-Haraka-GeoIP')
  txn.remove_header('X-Haraka-GeoIP-Received')
  txn.remove_header('X-Haraka-ASN')
  txn.remove_header('X-Haraka-ASN-Org')

  const r = connection.results.get(plugin_name)
  if (r) {
    if (r.country) txn.add_header('X-Haraka-GeoIP', r.human)
    // the asn plugin adds these headers when it found the ASN
    if (!connection.results.get('asn')?.asn) {
      if (r.asn) txn.add_header('X-Haraka-ASN', String(r.asn))
      if (r.asn_org) txn.add_header('X-Haraka-ASN-Org', r.asn_org)
    }
  }

  const received = []

  const rh = this.received_headers(connection)
  if (rh && rh.length) received.push(...rh)

  const oh = this.originating_headers(connection)
  if (oh) received.push(oh)

  if (received.length) {
    txn.add_header('X-Haraka-GeoIP-Received', received.join(' '))
  }
  next()
}

/**
 * @param {string | undefined} ip
 * @param {any} connection
 */
export function get_local_geo(ip, connection) {
  if (this.local_geoip) return

  if (!this.local_ip) this.local_ip = ip
  if (!this.local_ip) this.local_ip = this.cfg.main.public_ip
  if (!this.local_ip) {
    connection.logerror(this, "can't calculate distance, set public_ip in smtp.ini")
    return
  }

  if (!this.local_geoip) {
    this.local_geoip = this.get_geoip(this.local_ip)
  }

  if (!this.local_geoip) {
    connection.logerror(this, 'no GeoIP results for local_ip!')
  }
}

/**
 * @param {any} connection
 * @param {[number, number]} rll the remote latitude and longitude
 * @returns {Promise<string | undefined>} the distance in km
 */
export async function calculate_distance(connection, rll) {
  let l_ip = this.local_ip
  if (!l_ip) {
    try {
      l_ip = await net_utils.get_public_ip()
    } catch (err) {
      connection.results.add(this, { err })
    }
  }

  this.get_local_geo(l_ip, connection)
  if (!this.local_ip || !this.local_geoip) return

  const gl = this.local_geoip.location ? this.local_geoip.location : this.local_geoip
  const gcd = this.haversine(gl.latitude, gl.longitude, rll[0], rll[1])
  if (gcd && isNaN(gcd)) return

  connection.results.add(this, { distance: gcd })

  if (this.cfg.main.too_far && parseFloat(this.cfg.main.too_far) < parseFloat(gcd)) {
    connection.results.add(this, { too_far: true })
  }
  return gcd
}

/**
 * @param {number} lat1
 * @param {number} lon1
 * @param {number} lat2
 * @param {number} lon2
 * @returns {string} the great circle distance in whole km
 */
export function haversine(lat1, lon1, lat2, lon2) {
  // http://www.movable-type.co.uk/scripts/latlong.html
  const EARTH_RADIUS = 6371 // km
  function toRadians(v) {
    return (v * Math.PI) / 180
  }
  const deltaLat = toRadians(lat2 - lat1)
  const deltaLon = toRadians(lon2 - lon1)
  lat1 = toRadians(lat1)
  lat2 = toRadians(lat2)

  const a =
    Math.sin(deltaLat / 2) * Math.sin(deltaLat / 2) +
    Math.sin(deltaLon / 2) * Math.sin(deltaLon / 2) * Math.cos(lat1) * Math.cos(lat2)
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
  return (EARTH_RADIUS * c).toFixed(0)
}

/**
 * @param {any} connection
 * @returns {string[]} `ip:country` for each public IP in Received headers
 */
export function received_headers(connection) {
  const received = connection.transaction.header.get_all('received')
  if (!received.length) return []

  const results = []
  const ipany_re = net_utils.get_ipany_re('[\\[\\(](?:IPv6:)?', '[\\]\\)]')

  for (const header of received) {
    for (const match of [...header.matchAll(ipany_re)]) {
      if (net_utils.is_private_ip(match[1])) continue

      const gi = this.get_geoip(match[1])
      const country = get_country(gi)
      let logmsg = `received=${match[1]}`
      if (country) {
        logmsg += ` country=${country}`
        results.push(`${match[1]}:${country}`)
      }
      connection.loginfo(this, logmsg)
    }
  }
  return results
}

function get_country(gi) {
  if (!gi) return ''
  if (plugin_name === 'geoip-lite') return get_country_lite(gi)
  if (!gi.country) return ''
  if (!gi.country.iso_code) return ''
  return gi.country.iso_code
}

function get_country_lite(gi) {
  if (gi.country) return gi.country
  if (gi.countryCode) return gi.countryCode
  if (gi.code) return gi.code
  return ''
}

/**
 * @param {any} connection
 * @returns {string | undefined} `ip:country` from an originating IP header
 */
export function originating_headers(connection) {
  const txn = connection.transaction

  const orig =
    txn.header.get('x-originating-ip') ||
    txn.header.get('x-ip') ||
    txn.header.get('x-remote-ip')

  if (!orig) return

  const match = net_utils.get_ipany_re('(?:IPv6:)?').exec(orig)
  if (!match) return

  const found_ip = match[1]
  if (net_utils.is_private_ip(found_ip)) return

  const gi = this.get_geoip(found_ip)
  if (!gi) return

  connection.loginfo(this, `originating=${found_ip} ${gi.human}`)
  return `${found_ip}:${get_country(gi)}`
}
