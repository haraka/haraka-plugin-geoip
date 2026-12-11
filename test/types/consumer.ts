import * as geoip from 'haraka-plugin-geoip'

const km: string = geoip.haversine(47.673, -122.3419, 38, -97)
const [show, result]: [string[], geoip.GeoResult] = geoip.get_locales({})
const distance: Promise<string | undefined> = geoip.calculate_distance(
  {},
  [38, -97],
)
const received: string[] = geoip.received_headers({})
const originating: string | undefined = geoip.originating_headers({})

const hooks: Array<(...args: any[]) => unknown> = [
  geoip.register,
  geoip.lookup,
  geoip.lookup_maxmind,
  geoip.lookup_geoip_lite,
  geoip.add_headers,
]

// @ts-expect-error coordinates are numbers
geoip.haversine('47', -122, 38, -97)

export { km, show, result, distance, received, originating, hooks }
