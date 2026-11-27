<?php
/**
 * Sanity CMS HTTP Query API (GROQ) client with file caching and graceful error handling.
 */

require_once __DIR__ . '/config.php';

if (!function_exists('sanity_default_districts')) {
    function sanity_default_districts(): array
    {
        return [
            'Thiruvananthapuram', 'Kollam', 'Pathanamthitta', 'Alappuzha',
            'Kottayam', 'Idukki', 'Ernakulam', 'Thrissur',
            'Palakkad', 'Malappuram', 'Kozhikode', 'Wayanad', 'Kannur', 'Kasaragod',
        ];
    }
}

if (!function_exists('sanity_query')) {
    /**
     * Execute a GROQ query against Sanity HTTP Query API using PHP cURL.
     */
    function sanity_query(string $groq, array $params = []): array
    {
        $cfg = get_sanity_config();
        $projectId = trim($cfg['project_id']);

        if ($projectId === '' || $projectId === 'YOUR_PROJECT_ID') {
            return [
                'ok'     => false,
                'result' => null,
                'error'  => 'Sanity Project ID is not configured.',
            ];
        }

        $dataset = rawurlencode($cfg['dataset']);
        $apiVersion = ltrim($cfg['api_version'], 'v');
        // Use Sanity API CDN for published public content when no private token is set
        $useCdn = $cfg['use_cdn'] && $cfg['token'] === '';
        $host = $useCdn
            ? "{$projectId}.apicdn.sanity.io"
            : "{$projectId}.api.sanity.io";

        $queryParams = ['query' => $groq];
        foreach ($params as $k => $v) {
            $queryParams['$' . ltrim((string) $k, '$')] = json_encode($v);
        }

        $url = "https://{$host}/v{$apiVersion}/data/query/{$dataset}?" . http_build_query($queryParams);

        $headers = ['Accept: application/json'];
        if ($cfg['token'] !== '') {
            $headers[] = 'Authorization: Bearer ' . $cfg['token'];
        }

        $rawBody = false;
        $httpCode = 0;

        if (function_exists('curl_init')) {
            $ch = curl_init($url);
            curl_setopt_array($ch, [
                CURLOPT_RETURNTRANSFER => true,
                CURLOPT_TIMEOUT        => 12,
                CURLOPT_CONNECTTIMEOUT => 5,
                CURLOPT_HTTPHEADER     => $headers,
                CURLOPT_SSL_VERIFYPEER => true,
            ]);
            $rawBody = curl_exec($ch);
            $curlErr = curl_error($ch);
            $httpCode = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
            curl_close($ch);

            if ($rawBody === false || $curlErr !== '') {
                error_log('[Sanity cURL Error] ' . $curlErr);
                return [
                    'ok'     => false,
                    'result' => null,
                    'error'  => 'Unable to reach Sanity API.',
                ];
            }
        } else {
            $context = stream_context_create([
                'http' => [
                    'method'        => 'GET',
                    'header'        => implode("\r\n", $headers),
                    'timeout'       => 12,
                    'ignore_errors' => true,
                ],
            ]);
            $rawBody = @file_get_contents($url, false, $context);
            if ($rawBody === false) {
                return [
                    'ok'     => false,
                    'result' => null,
                    'error'  => 'Unable to reach Sanity API (cURL unavailable).',
                ];
            }
            if (isset($http_response_header[0]) && preg_match('/\s(\d{3})\s/', $http_response_header[0], $m)) {
                $httpCode = (int) $m[1];
            } else {
                $httpCode = 200;
            }
        }

        $decoded = json_decode((string) $rawBody, true);
        if ($httpCode < 200 || $httpCode >= 300 || !is_array($decoded)) {
            $apiErr = is_array($decoded) ? ($decoded['error']['description'] ?? $decoded['message'] ?? 'HTTP ' . $httpCode) : 'Invalid JSON response';
            error_log('[Sanity API Error] ' . $apiErr);
            return [
                'ok'     => false,
                'result' => null,
                'error'  => 'Sanity API error: ' . $apiErr,
            ];
        }

        return [
            'ok'     => true,
            'result' => $decoded['result'] ?? [],
            'error'  => null,
        ];
    }
}

if (!function_exists('sanity_transform_bus_routes')) {
    /**
     * Transform Sanity busRoute documents into the frontend structure:
     * - districts: list of Kerala districts
     * - data: [district => [routeName => [busEntry, ...]]]
     * - routeMeta: ["district::routeName" => route metadata & stops]
     */
    function sanity_transform_bus_routes(array $rawDocs, array $districtNames = []): array
    {
        $cleanDistricts = array_values(array_filter(array_map(
            static fn($d): string => trim((string) $d),
            $districtNames
        ), static fn(string $d): bool => $d !== ''));

        $districts = count($cleanDistricts) > 0 ? $cleanDistricts : sanity_default_districts();
        $data = [];
        $routeMeta = [];
        $slCounter = 1;

        foreach ($rawDocs as $doc) {
            if (!is_array($doc)) {
                continue;
            }

            $district = trim((string) ($doc['district'] ?? ''));
            $routeName = trim((string) ($doc['routeName'] ?? ''));
            if ($district === '' || $routeName === '') {
                continue;
            }

            if (!in_array($district, $districts, true)) {
                $districts[] = $district;
            }

            $stopsList = [];
            if (!empty($doc['stops']) && is_array($doc['stops'])) {
                foreach ($doc['stops'] as $idx => $stop) {
                    if (!is_array($stop)) {
                        continue;
                    }
                    $stopName = trim((string) ($stop['stopName'] ?? ''));
                    if ($stopName === '') {
                        continue;
                    }
                    $stopsList[] = [
                        'stopName'      => $stopName,
                        'stopOrder'     => isset($stop['stopOrder']) ? (int) $stop['stopOrder'] : ($idx + 1),
                        'arrivalTime'   => trim((string) ($stop['arrivalTime'] ?? '')),
                        'departureTime' => trim((string) ($stop['departureTime'] ?? '')),
                        'description'   => trim((string) ($stop['description'] ?? '')),
                    ];
                }
                usort($stopsList, static fn(array $a, array $b): int => $a['stopOrder'] <=> $b['stopOrder']);
            }

            $stopsCsv = implode(',', array_map(static fn(array $s): string => $s['stopName'], $stopsList));
            $metaKey = $district . '::' . $routeName;

            $routeMeta[$metaKey] = [
                'id'            => (string) ($doc['_id'] ?? ''),
                'routeName'     => $routeName,
                'routeNumber'   => trim((string) ($doc['routeNumber'] ?? '')),
                'slug'          => trim((string) ($doc['slug'] ?? '')),
                'district'      => $district,
                'startingPoint' => trim((string) ($doc['startingPoint'] ?? '')),
                'destination'   => trim((string) ($doc['destination'] ?? '')),
                'busOperator'   => trim((string) ($doc['busOperator'] ?? '')),
                'busType'       => trim((string) ($doc['busType'] ?? '')),
                'fare'          => trim((string) ($doc['fare'] ?? '')),
                'description'   => trim((string) ($doc['description'] ?? '')),
                'imageUrl'      => trim((string) ($doc['imageUrl'] ?? '')),
                'imageAlt'      => trim((string) ($doc['imageAlt'] ?? $routeName)),
                'mapLink'       => trim((string) ($doc['mapLink'] ?? '')),
                'stops'         => $stopsList,
            ];

            if (!isset($data[$district])) {
                $data[$district] = [];
            }
            if (!isset($data[$district][$routeName])) {
                $data[$district][$routeName] = [];
            }

            $buses = is_array($doc['buses'] ?? null) ? $doc['buses'] : [];
            $schedules = is_array($doc['schedules'] ?? null) ? $doc['schedules'] : [];

            if (count($buses) > 0) {
                foreach ($buses as $busDoc) {
                    if (!is_array($busDoc)) {
                        continue;
                    }
                    $busName = trim((string) ($busDoc['busName'] ?? $doc['busOperator'] ?? $routeName));
                    $busNumber = trim((string) ($busDoc['busNumber'] ?? $doc['routeNumber'] ?? '—'));
                    $operatingDays = is_array($busDoc['operatingDays'] ?? null)
                        ? array_values(array_filter(array_map('strval', $busDoc['operatingDays'])))
                        : [];

                    $busStopsList = [];
                    if (!empty($busDoc['stops']) && is_array($busDoc['stops'])) {
                        foreach ($busDoc['stops'] as $bIdx => $bStop) {
                            if (!is_array($bStop)) {
                                continue;
                            }
                            $bStopName = trim((string) ($bStop['stopName'] ?? ''));
                            if ($bStopName === '') {
                                continue;
                            }
                            $busStopsList[] = [
                                'stopName'      => $bStopName,
                                'stopOrder'     => isset($bStop['stopOrder']) ? (int) $bStop['stopOrder'] : ($bIdx + 1),
                                'arrivalTime'   => trim((string) ($bStop['arrivalTime'] ?? '')),
                                'departureTime' => trim((string) ($bStop['departureTime'] ?? '')),
                                'description'   => trim((string) ($bStop['description'] ?? '')),
                            ];
                        }
                        usort($busStopsList, static fn(array $a, array $b): int => $a['stopOrder'] <=> $b['stopOrder']);
                    }

                    $effectiveStops = count($busStopsList) > 0 ? $busStopsList : $stopsList;
                    $effectiveStopsCsv = count($busStopsList) > 0
                        ? implode(',', array_map(static fn(array $s): string => $s['stopName'], $busStopsList))
                        : $stopsCsv;

                    $slVal = isset($busDoc['sl']) && is_numeric($busDoc['sl']) ? (int) $busDoc['sl'] : $slCounter++;

                    $data[$district][$routeName][] = [
                        'sl'            => $slVal,
                        'name'          => $busName !== '' ? $busName : $routeName,
                        'reg'           => $busNumber !== '' ? $busNumber : '—',
                        'route'         => $effectiveStopsCsv,
                        'stops'         => $effectiveStops,
                        'departureTime' => trim((string) ($busDoc['departureTime'] ?? '')),
                        'arrivalTime'   => trim((string) ($busDoc['arrivalTime'] ?? '')),
                        'operatingDays' => $operatingDays,
                        'busType'       => trim((string) ($busDoc['busType'] ?? $doc['busType'] ?? '')),
                        'fare'          => trim((string) ($busDoc['fare'] ?? $doc['fare'] ?? '')),
                        'status'        => 'active',
                        'routeNumber'   => $routeMeta[$metaKey]['routeNumber'],
                        'startingPoint' => $routeMeta[$metaKey]['startingPoint'],
                        'destination'   => $routeMeta[$metaKey]['destination'],
                        'busOperator'   => $routeMeta[$metaKey]['busOperator'],
                        'description'   => $routeMeta[$metaKey]['description'],
                        'imageUrl'      => $routeMeta[$metaKey]['imageUrl'],
                        'imageAlt'      => $routeMeta[$metaKey]['imageAlt'],
                        'mapLink'       => $routeMeta[$metaKey]['mapLink'],
                    ];
                }
            } elseif (count($schedules) > 0) {
                foreach ($schedules as $sched) {
                    if (!is_array($sched)) {
                        continue;
                    }
                    $busName = trim((string) ($sched['busName'] ?? $doc['busOperator'] ?? $routeName));
                    $busNumber = trim((string) ($sched['busNumber'] ?? $doc['routeNumber'] ?? '—'));
                    $operatingDays = is_array($sched['operatingDays'] ?? null)
                        ? array_values(array_filter(array_map('strval', $sched['operatingDays'])))
                        : [];

                    $data[$district][$routeName][] = [
                        'sl'            => $slCounter++,
                        'name'          => $busName !== '' ? $busName : $routeName,
                        'reg'           => $busNumber !== '' ? $busNumber : '—',
                        'route'         => $stopsCsv,
                        'stops'         => $stopsList,
                        'departureTime' => trim((string) ($sched['departureTime'] ?? '')),
                        'arrivalTime'   => trim((string) ($sched['arrivalTime'] ?? '')),
                        'operatingDays' => $operatingDays,
                        'busType'       => trim((string) ($sched['busType'] ?? $doc['busType'] ?? '')),
                        'fare'          => trim((string) ($sched['fare'] ?? $doc['fare'] ?? '')),
                        'status'        => trim((string) ($sched['status'] ?? 'active')),
                        'routeNumber'   => $routeMeta[$metaKey]['routeNumber'],
                        'startingPoint' => $routeMeta[$metaKey]['startingPoint'],
                        'destination'   => $routeMeta[$metaKey]['destination'],
                        'busOperator'   => $routeMeta[$metaKey]['busOperator'],
                        'description'   => $routeMeta[$metaKey]['description'],
                        'imageUrl'      => $routeMeta[$metaKey]['imageUrl'],
                        'imageAlt'      => $routeMeta[$metaKey]['imageAlt'],
                        'mapLink'       => $routeMeta[$metaKey]['mapLink'],
                    ];
                }
            } else {
                // Route published without individual schedules yet: still surface route details
                $fallbackName = $routeMeta[$metaKey]['busOperator'] !== ''
                    ? $routeMeta[$metaKey]['busOperator']
                    : $routeName;
                $fallbackReg = $routeMeta[$metaKey]['routeNumber'] !== ''
                    ? $routeMeta[$metaKey]['routeNumber']
                    : 'Route';

                $data[$district][$routeName][] = [
                    'sl'            => $slCounter++,
                    'name'          => $fallbackName,
                    'reg'           => $fallbackReg,
                    'route'         => $stopsCsv,
                    'stops'         => $stopsList,
                    'departureTime' => '',
                    'arrivalTime'   => '',
                    'operatingDays' => [],
                    'busType'       => $routeMeta[$metaKey]['busType'],
                    'fare'          => $routeMeta[$metaKey]['fare'],
                    'status'        => 'active',
                    'routeNumber'   => $routeMeta[$metaKey]['routeNumber'],
                    'startingPoint' => $routeMeta[$metaKey]['startingPoint'],
                    'destination'   => $routeMeta[$metaKey]['destination'],
                    'busOperator'   => $routeMeta[$metaKey]['busOperator'],
                    'description'   => $routeMeta[$metaKey]['description'],
                    'imageUrl'      => $routeMeta[$metaKey]['imageUrl'],
                    'imageAlt'      => $routeMeta[$metaKey]['imageAlt'],
                    'mapLink'       => $routeMeta[$metaKey]['mapLink'],
                ];
            }
        }

        return [
            'districts' => $districts,
            'data'      => $data,
            'routeMeta' => $routeMeta,
        ];
    }
}

if (!function_exists('sanity_get_bus_routes_payload')) {
    /**
     * Fetch published bus routes, stops, and schedules from Sanity with file caching.
     */
    function sanity_get_bus_routes_payload(bool $forceRefresh = false): array
    {
        $cfg = get_sanity_config();
        $cacheDir = dirname(__DIR__) . '/cache';
        $cacheFile = $cacheDir . '/sanity-routes.json';
        $ttl = $cfg['cache_ttl'];

        if (!$forceRefresh && $ttl > 0 && is_file($cacheFile) && is_readable($cacheFile)) {
            $age = time() - (int) filemtime($cacheFile);
            if ($age < $ttl) {
                $cached = json_decode((string) file_get_contents($cacheFile), true);
                if (is_array($cached) && !empty($cached['ok'])) {
                    $cached['source'] = 'cache';
                    return $cached;
                }
            }
        }

        $groq = '{'
            . '"districts": *[_type == "district" && coalesce(isActive, true) == true] | order(coalesce(order, 999) asc, name asc).name,'
            . '"routes": *[_type == "busRoute" && coalesce(isActive, true) == true] | order(coalesce(district->name, district) asc, routeName asc) {'
            . '  _id,'
            . '  routeName,'
            . '  routeNumber,'
            . '  "slug": slug.current,'
            . '  "district": coalesce(district->name, district),'
            . '  startingPoint,'
            . '  destination,'
            . '  busOperator,'
            . '  busType,'
            . '  fare,'
            . '  description,'
            . '  "imageUrl": routeImage.asset->url,'
            . '  "imageAlt": routeImage.alt,'
            . '  mapLink,'
            . '  "stops": stops[] | order(stopOrder asc) {'
            . '    stopName, stopOrder, arrivalTime, departureTime, description'
            . '  },'
            . '  "schedules": schedules[coalesce(status, "active") != "inactive"] {'
            . '    busName, busNumber, departureTime, arrivalTime, operatingDays, busType, fare, status'
            . '  },'
            . '  "buses": *[_type == "bus" && route._ref == ^._id && coalesce(isActive, true) == true] | order(coalesce(sl, 9999) asc, busName asc) {'
            . '    _id, sl, busName, busNumber, departureTime, arrivalTime, operatingDays, busType, fare,'
            . '    "stops": stops[] | order(stopOrder asc) {'
            . '      stopName, stopOrder, arrivalTime, departureTime, description'
            . '    }'
            . '  }'
            . '}'
            . '}';

        $res = sanity_query($groq);

        if ($res['ok'] && is_array($res['result'])) {
            $routesResult = is_array($res['result']['routes'] ?? null) ? $res['result']['routes'] : [];
            $districtsResult = is_array($res['result']['districts'] ?? null) ? $res['result']['districts'] : [];
            $transformed = sanity_transform_bus_routes($routesResult, $districtsResult);
            $payload = [
                'ok'        => true,
                'source'    => 'sanity',
                'districts' => $transformed['districts'],
                'data'      => $transformed['data'],
                'routeMeta' => $transformed['routeMeta'],
                'error'     => null,
            ];

            if (!is_dir($cacheDir)) {
                @mkdir($cacheDir, 0755, true);
            }
            if (is_dir($cacheDir) && is_writable($cacheDir)) {
                @file_put_contents($cacheFile, json_encode($payload, JSON_UNESCAPED_UNICODE));
            }

            return $payload;
        }

        // Graceful fallback to stale cache if Sanity API is temporarily unreachable
        if (is_file($cacheFile) && is_readable($cacheFile)) {
            $stale = json_decode((string) file_get_contents($cacheFile), true);
            if (is_array($stale) && !empty($stale['ok'])) {
                $stale['source'] = 'stale-cache';
                return $stale;
            }
        }

        return [
            'ok'        => false,
            'source'    => 'error',
            'districts' => sanity_default_districts(),
            'data'      => [],
            'routeMeta' => [],
            'error'     => $res['error'] ?? 'Unable to load bus routes at the moment.',
        ];
    }
}
