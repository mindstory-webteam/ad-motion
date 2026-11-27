<?php
/**
 * Server-side Sanity CMS configuration loader.
 * Reads environment variables and optional .env.local / .env files.
 * Never expose private credentials to frontend HTML or JavaScript.
 */

if (!function_exists('admotion_load_env_file')) {
    function admotion_load_env_file(string $path): array
    {
        if (!is_file($path) || !is_readable($path)) {
            return [];
        }

        $vars = [];
        $lines = file($path, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
        if ($lines === false) {
            return [];
        }

        foreach ($lines as $line) {
            $trimmed = trim($line);
            if ($trimmed === '' || str_starts_with($trimmed, '#')) {
                continue;
            }
            $eqPos = strpos($trimmed, '=');
            if ($eqPos === false) {
                continue;
            }
            $key = trim(substr($trimmed, 0, $eqPos));
            $val = trim(substr($trimmed, $eqPos + 1));
            if (
                (str_starts_with($val, '"') && str_ends_with($val, '"')) ||
                (str_starts_with($val, "'") && str_ends_with($val, "'"))
            ) {
                $val = substr($val, 1, -1);
            }
            if ($key !== '') {
                $vars[$key] = $val;
            }
        }

        return $vars;
    }
}

if (!function_exists('get_sanity_config')) {
    function get_sanity_config(): array
    {
        static $cached = null;
        if ($cached !== null) {
            return $cached;
        }

        $rootDir = dirname(__DIR__);
        $envVars = array_merge(
            admotion_load_env_file($rootDir . '/.env'),
            admotion_load_env_file($rootDir . '/.env.local')
        );

        $getVal = static function (string $key, string $default = '') use ($envVars): string {
            $sysVal = getenv($key);
            if ($sysVal !== false && $sysVal !== '') {
                return (string) $sysVal;
            }
            if (isset($_ENV[$key]) && $_ENV[$key] !== '') {
                return (string) $_ENV[$key];
            }
            if (isset($envVars[$key]) && $envVars[$key] !== '') {
                return (string) $envVars[$key];
            }
            return $default;
        };

        $useCdnRaw = strtolower($getVal('SANITY_USE_CDN', 'true'));
        $useCdn = !in_array($useCdnRaw, ['false', '0', 'no', 'off'], true);

        $cached = [
            'project_id'  => $getVal('SANITY_PROJECT_ID', 'mognkdx2'),
            'dataset'     => $getVal('SANITY_DATASET', 'production'),
            'api_version' => $getVal('SANITY_API_VERSION', '2025-02-19'),
            'use_cdn'     => $useCdn,
            'token'       => $getVal('SANITY_TOKEN', ''),
            'cache_ttl'   => max(0, (int) $getVal('SANITY_CACHE_TTL', '300')),
        ];

        return $cached;
    }
}
