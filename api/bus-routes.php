<?php
/**
 * Public JSON endpoint for bus routes & schedules fetched from Sanity CMS.
 */

header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');

require_once __DIR__ . '/../includes/sanity.php';

$forceRefresh = isset($_GET['refresh']) && $_GET['refresh'] === '1';
$payload = sanity_get_bus_routes_payload($forceRefresh);

if (!$payload['ok']) {
    http_response_code(503);
}

echo json_encode([
    'ok'        => $payload['ok'],
    'source'    => $payload['source'],
    'districts' => $payload['districts'],
    'data'      => $payload['data'],
    'routeMeta' => $payload['routeMeta'],
    'error'     => $payload['ok'] ? null : 'Bus route data is temporarily unavailable. Please try again shortly.',
], JSON_UNESCAPED_UNICODE);
