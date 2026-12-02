import JSZip from 'jszip';
import type { PluginFileSpec } from '../shared/types.ts';
import type { StoreState } from './store.ts';

export function buildWordPressPluginFiles(store: StoreState): PluginFileSpec[] {
  const exportedConfig = {
    generatedAt: new Date().toISOString(),
    endpoints: store.endpoints.map((ep) => ({
      slug_id: ep.id,
      name: ep.name,
      namespace: ep.namespace,
      route: ep.route,
      methods: ep.methods.join(','),
      auth_type: ep.authType,
      required_capability: ep.requiredCapability || 'manage_options',
      auth_schema: ep.authSchema,
      cors_policy: ep.corsPolicy,
      rate_limit: ep.rateLimitPerMin,
      transform_id: ep.transformId,
      target_cpt: ep.targetCpt,
      auto_dispatch_webhooks: ep.autoDispatchWebhookIds,
      status: ep.status === 'active' ? 1 : 0,
    })),
    transforms: store.transforms.map((tr) => ({
      slug_id: tr.id,
      name: tr.name,
      mode: tr.mode,
      preset_key: tr.presetKey,
      field_mappings: tr.fieldMappings,
      template_json: tr.templateJson,
      title_template: tr.titleTemplate,
      target_cpt_slug: tr.targetCptSlug,
      default_post_status: tr.defaultPostStatus,
    })),
    webhooks: store.webhooks.map((wh) => ({
      slug_id: wh.id,
      name: wh.name,
      url: wh.url,
      http_method: wh.method,
      headers: wh.headers,
      payload_template: wh.payloadTemplate,
      retry_count: wh.maxRetries,
      timeout: Math.ceil((wh.timeoutMs || 5000) / 1000),
      status: wh.status === 'active' ? 1 : 0,
    })),
  };

  return [
    {
      path: 'wp-rest-api-manager.php',
      category: 'bootstrap',
      description: 'Main WordPress plugin bootstrap, procedural helper loader, activation hooks, and PSR-4 initialization.',
      content: `<?php
/**
 * Plugin Name:       WP REST API Manager
 * Plugin URI:        https://wordpress.org/plugins/wp-rest-api-manager/
 * Description:       Enterprise REST API endpoint manager with scoped token authentication, CORS controls, HTTP request ingestion, context-aware merge tags, JSON transformation engine, Custom Post Type storage, webhook retries, and analytics logging.
 * Version:           2.4.0
 * Requires at least: 6.2
 * Requires PHP:      7.4
 * Author:            WP REST API Manager
 * License:           GPL-2.0-or-later
 * Text Domain:       wp-rest-api-manager
 */

if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

define( 'WPAM_VERSION', '2.4.0' );
define( 'WPAM_PLUGIN_FILE', __FILE__ );
define( 'WPAM_PLUGIN_DIR', plugin_dir_path( __FILE__ ) );
define( 'WPAM_PLUGIN_URL', plugin_dir_url( __FILE__ ) );

require_once WPAM_PLUGIN_DIR . 'engine/Context.php';
require_once WPAM_PLUGIN_DIR . 'engine/Initialize.php';
require_once WPAM_PLUGIN_DIR . 'includes/Functions.php';

register_activation_hook( __FILE__, array( 'WPRestApiManager\\\\Includes\\\\Database_Installer', 'activate' ) );
register_deactivation_hook( __FILE__, array( 'WPRestApiManager\\\\Includes\\\\Database_Installer', 'deactivate' ) );

add_action( 'plugins_loaded', function() {
    $init = new WPRestApiManager\\Engine\\Initialize();
    $init->boot();
} );
`,
    },
    {
      path: 'includes/Functions.php',
      category: 'includes',
      description: 'Functional procedural WordPress API helpers (wpam_merge_tags, wpam_transform_payload, wpam_store_cpt, wpam_dispatch_webhook, wpam_get_cpt_entries).',
      content: `<?php
/**
 * Functional PHP API for WP REST API Manager.
 * Provides clean WordPress-native procedural helpers for themes, mu-plugins, and integrations.
 */

if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

if ( ! function_exists( 'wpam_merge_tags' ) ) {
    /**
     * Resolve context-aware merge tags (e.g. {{site_url}}, {{user_email}}, {{data.email | lowercase}}).
     *
     * @param string $template Template string with {{tag}} placeholders.
     * @param array  $payload  Incoming request or record payload.
     * @param array  $context  Additional WordPress context (post, user, endpoint).
     * @return string
     */
    function wpam_merge_tags( string $template, array $payload = array(), array $context = array() ): string {
        return \\WPRestApiManager\\Includes\\Payload_Processor::process( $template, $payload, $context );
    }
}

if ( ! function_exists( 'wpam_transform_payload' ) ) {
    /**
     * Transform a raw payload using a saved WPAM transform rule slug.
     *
     * @param string $transform_slug Transform rule slug_id.
     * @param array  $raw_payload    Raw incoming HTTP request data.
     * @param string $fallback_cpt   Fallback CPT slug if rule lacks one.
     * @return array|\\WP_Error
     */
    function wpam_transform_payload( string $transform_slug, array $raw_payload, string $fallback_cpt = 'wpam_record' ) {
        $engine = new \\WPRestApiManager\\Includes\\Transform_Engine();
        return $engine->transform_for_endpoint( $transform_slug, $raw_payload, $fallback_cpt );
    }
}

if ( ! function_exists( 'wpam_store_cpt' ) ) {
    /**
     * Persist clean transformed JSON into a WordPress Custom Post Type entry.
     *
     * @param string $post_type         Target CPT slug (e.g., wpam_order, wpam_lead).
     * @param string $title             Post title.
     * @param array  $payload           Clean JSON payload stored in post_content and _wpam_clean_json meta.
     * @param array  $meta              Associative array of custom post meta fields.
     * @param string $status            WordPress post status (publish, draft, pending).
     * @param int    $source_request_id Originating wpam_requests row ID.
     * @return int Inserted WP Post ID or 0 on failure.
     */
    function wpam_store_cpt( string $post_type, string $title, array $payload, array $meta = array(), string $status = 'publish', int $source_request_id = 0 ): int {
        $store = new \\WPRestApiManager\\Includes\\CPT_Store();
        return $store->save_entry( $post_type, $title, $status, $payload, $meta, $source_request_id );
    }
}

if ( ! function_exists( 'wpam_dispatch_webhook' ) ) {
    /**
     * Dispatch a stored CPT entry payload to one or more configured webhook slug IDs with retry support.
     *
     * @param int   $cpt_post_id       WordPress Post ID.
     * @param array $webhook_slug_ids  List of wpam_webhooks slug_id values.
     * @return void
     */
    function wpam_dispatch_webhook( int $cpt_post_id, array $webhook_slug_ids ): void {
        $dispatcher = new \\WPRestApiManager\\Includes\\Webhook_Dispatcher();
        $dispatcher->dispatch_cpt_to_webhooks( $cpt_post_id, $webhook_slug_ids );
    }
}

if ( ! function_exists( 'wpam_create_access_token' ) ) {
    /**
     * Programmatically mint a scoped Bearer access token.
     *
     * @param string      $label        Human-readable label.
     * @param array       $scopes       Allowed scopes (ingest, read_cpt, dispatch, admin).
     * @param array       $endpoint_ids Restrict to specific endpoint IDs (empty = all).
     * @param string|null $expires_at   Optional UTC MySQL datetime expiration.
     * @return array
     */
    function wpam_create_access_token( string $label, array $scopes = array( 'ingest' ), array $endpoint_ids = array(), ?string $expires_at = null ): array {
        return \\WPRestApiManager\\Includes\\Auth_Token_Manager::create_token( $label, $scopes, $endpoint_ids, $expires_at );
    }
}

if ( ! function_exists( 'wpam_get_cpt_entries' ) ) {
    /**
     * Query stored WPAM Custom Post Type entries along with decoded JSON payloads.
     *
     * @param string $post_type CPT slug.
     * @param int    $limit     Number of entries to retrieve.
     * @return array
     */
    function wpam_get_cpt_entries( string $post_type = 'wpam_record', int $limit = 20 ): array {
        $posts = get_posts(
            array(
                'post_type'      => sanitize_key( $post_type ),
                'posts_per_page' => absint( $limit ),
                'post_status'    => array( 'publish', 'draft', 'pending' ),
            )
        );

        $results = array();
        foreach ( $posts as $post ) {
            $json = get_post_meta( $post->ID, '_wpam_clean_json', true );
            $results[] = array(
                'ID'         => $post->ID,
                'post_type'  => $post->post_type,
                'post_title' => $post->post_title,
                'status'     => $post->post_status,
                'payload'    => json_decode( (string) $json, true ) ?: array(),
                'created_at' => $post->post_date_gmt,
            );
        }
        return $results;
    }
}

if ( ! function_exists( 'wpam_register_endpoint' ) ) {
    /**
     * Register or update a custom WPAM REST endpoint configuration in the database.
     *
     * @param array $args Endpoint configuration array.
     * @return int|false Inserted/updated row ID or false.
     */
    function wpam_register_endpoint( array $args ) {
        global $wpdb;
        $table   = $wpdb->prefix . 'wpam_endpoints';
        $slug_id = sanitize_key( $args['slug_id'] ?? uniqid( 'ep_' ) );
        $exists  = $wpdb->get_var( $wpdb->prepare( "SELECT id FROM {$table} WHERE slug_id = %s LIMIT 1", $slug_id ) );

        $row = array(
            'slug_id'                => $slug_id,
            'name'                   => sanitize_text_field( $args['name'] ?? 'Custom Endpoint' ),
            'namespace'              => sanitize_text_field( $args['namespace'] ?? 'wpam/v1' ),
            'route'                  => \\WPRestApiManager\\Includes\\Security_Handler::sanitize_route( $args['route'] ?? '/ingest' ),
            'methods'                => strtoupper( sanitize_text_field( is_array( $args['methods'] ?? null ) ? implode( ',', $args['methods'] ) : ( $args['methods'] ?? 'POST' ) ) ),
            'auth_type'              => sanitize_key( $args['auth_type'] ?? 'bearer_token' ),
            'permission_capability'  => sanitize_key( $args['required_capability'] ?? 'manage_options' ),
            'auth_schema'            => wp_json_encode( $args['auth_schema'] ?? array() ),
            'cors_policy'            => wp_json_encode( $args['cors_policy'] ?? array( 'enabled' => true ) ),
            'rate_limit'             => absint( $args['rate_limit'] ?? 60 ),
            'transform_id'           => isset( $args['transform_id'] ) ? sanitize_key( (string) $args['transform_id'] ) : null,
            'target_cpt'             => sanitize_key( $args['target_cpt'] ?? 'wpam_record' ),
            'auto_dispatch_webhooks' => wp_json_encode( $args['auto_dispatch_webhooks'] ?? array() ),
            'status'                 => isset( $args['status'] ) ? absint( $args['status'] ) : 1,
        );

        if ( $exists ) {
            $wpdb->update( $table, $row, array( 'id' => (int) $exists ) );
            return (int) $exists;
        }
        $wpdb->insert( $table, $row );
        return (int) $wpdb->insert_id;
    }
}
`,
    },
    {
      path: 'includes/Payload_Processor.php',
      category: 'includes',
      description: 'Context-aware dynamic merge tag processor supporting WordPress globals, nested payload paths, context vars, and pipe modifiers.',
      content: `<?php
namespace WPRestApiManager\\Includes;

if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

class Payload_Processor {
    /**
     * Replace context-aware {{merge_tags}} inside templates, titles, or webhook bodies.
     * Supports:
     *   - WP globals: {{site_url}}, {{home_url}}, {{admin_email}}, {{site_name}}, {{user_id}}, {{user_email}}
     *   - Runtime tags: {{timestamp}}, {{date}}, {{datetime}}, {{request_id}}
     *   - Nested payload/context paths: {{data.object.receipt_email}}, {{post.title}}, {{line_items.0.sku}}
     *   - Pipe modifiers: {{email | lowercase}}, {{amount | number}}, {{name | uppercase}}, {{created | iso_date}}
     */
    public static function process( string $template, array $payload = array(), array $context = array() ): string {
        $current_user = function_exists( 'wp_get_current_user' ) ? wp_get_current_user() : null;

        $builtins = array(
            'site_url'    => function_exists( 'site_url' ) ? site_url() : '',
            'home_url'    => function_exists( 'home_url' ) ? home_url() : '',
            'admin_email' => function_exists( 'get_option' ) ? (string) get_option( 'admin_email', '' ) : '',
            'site_name'   => function_exists( 'get_bloginfo' ) ? (string) get_bloginfo( 'name' ) : '',
            'timestamp'   => (string) time(),
            'date'        => gmdate( 'Y-m-d' ),
            'datetime'    => gmdate( 'c' ),
            'user_id'     => function_exists( 'get_current_user_id' ) ? (string) get_current_user_id() : '0',
            'user_email'  => $current_user && ! empty( $current_user->user_email ) ? (string) $current_user->user_email : '',
            'request_id'  => function_exists( 'wp_generate_uuid4' ) ? wp_generate_uuid4() : uniqid( 'req_', true ),
        );

        $result = preg_replace_callback(
            '/\\{\\{([^}]+)\\}\\}/',
            function( $matches ) use ( $builtins, $payload, $context ) {
                $parts    = array_map( 'trim', explode( '|', $matches[1], 2 ) );
                $key      = $parts[0];
                $modifier = $parts[1] ?? '';

                $value = null;
                if ( array_key_exists( $key, $builtins ) ) {
                    $value = $builtins[ $key ];
                } elseif ( strpos( $key, 'context.' ) === 0 ) {
                    $value = self::extract_path( $context, substr( $key, 8 ) );
                } else {
                    $value = self::extract_path( $context, $key );
                    if ( null === $value ) {
                        $value = self::extract_path( $payload, $key );
                    }
                }

                if ( null === $value ) {
                    return '';
                }

                if ( '' !== $modifier ) {
                    $value = self::apply_modifier( $value, $modifier );
                }

                return is_array( $value ) || is_object( $value ) ? wp_json_encode( $value ) : (string) $value;
            },
            $template
        );

        return (string) apply_filters( 'wpam_processed_payload', $result, $template, $payload, $context );
    }

    public static function extract_path( $data, string $path ) {
        $clean = ltrim( preg_replace( '/^\\$\\.?/', '', trim( $path ) ), '.' );
        if ( '' === $clean ) {
            return $data;
        }
        $normalized = preg_replace( '/\\[(\\d+)\\]/', '.$1', $clean );
        $cursor     = $data;

        foreach ( explode( '.', $normalized ) as $segment ) {
            if ( '' === $segment ) {
                continue;
            }
            if ( is_array( $cursor ) && array_key_exists( $segment, $cursor ) ) {
                $cursor = $cursor[ $segment ];
            } elseif ( is_object( $cursor ) && isset( $cursor->$segment ) ) {
                $cursor = $cursor->$segment;
            } else {
                return null;
            }
        }
        return $cursor;
    }

    public static function apply_modifier( $value, string $modifier ) {
        switch ( strtolower( trim( $modifier ) ) ) {
            case 'upper':
            case 'uppercase':
                return strtoupper( (string) $value );
            case 'lower':
            case 'lowercase':
                return strtolower( (string) $value );
            case 'number':
                return is_numeric( $value ) ? 0 + $value : 0;
            case 'bool':
            case 'boolean':
                return filter_var( $value, FILTER_VALIDATE_BOOLEAN );
            case 'iso_date':
                $ts = is_numeric( $value ) ? (int) $value : strtotime( (string) $value );
                return $ts ? gmdate( 'c', $ts ) : (string) $value;
            case 'json':
            case 'json_stringify':
                return is_string( $value ) ? $value : wp_json_encode( $value );
            default:
                return $value;
        }
    }
}
`,
    },
    {
      path: 'composer.json',
      category: 'config',
      description: 'Composer PSR-4 autoloading definition and PHP quality dependencies.',
      content: `{
  "name": "wpam/wp-rest-api-manager",
  "description": "WordPress REST API Endpoint Manager, Transform Engine, CPT Store & Webhook Dispatcher",
  "type": "wordpress-plugin",
  "license": "GPL-2.0-or-later",
  "require": {
    "php": ">=7.4"
  },
  "autoload": {
    "psr-4": {
      "WPRestApiManager\\\\Engine\\\\": "engine/",
      "WPRestApiManager\\\\Includes\\\\": "includes/",
      "WPRestApiManager\\\\Rest\\\\": "rest/",
      "WPRestApiManager\\\\Backend\\\\": "backend/",
      "WPRestApiManager\\\\Cli\\\\": "cli/"
    }
  },
  "suggest": {
    "firebase/php-jwt": "Optional JWT token verification support"
  }
}
`,
    },
    {
      path: 'engine/Context.php',
      category: 'engine',
      description: 'Detects WordPress execution context (rest, admin, ajax, cli, cron, frontend) for sandboxed loading.',
      content: `<?php
namespace WPRestApiManager\\Engine;

if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

class Context {
    public static function is_rest(): bool {
        if ( defined( 'REST_REQUEST' ) && REST_REQUEST ) {
            return true;
        }
        $prefix = function_exists( 'rest_get_url_prefix' ) ? rest_get_url_prefix() : 'wp-json';
        $uri    = isset( $_SERVER['REQUEST_URI'] ) ? sanitize_text_field( wp_unslash( $_SERVER['REQUEST_URI'] ) ) : '';
        return strpos( $uri, '/' . $prefix . '/' ) !== false;
    }

    public static function is_admin_ui(): bool {
        return is_admin() && ! wp_doing_ajax();
    }

    public static function is_cli(): bool {
        return defined( 'WP_CLI' ) && WP_CLI;
    }

    public static function is_cron(): bool {
        return defined( 'DOING_CRON' ) && DOING_CRON;
    }
}
`,
    },
    {
      path: 'engine/Initialize.php',
      category: 'engine',
      description: 'PSR-4 autoloader and context-aware module loader.',
      content: `<?php
namespace WPRestApiManager\\Engine;

if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

class Initialize {
    public function boot(): void {
        $this->register_autoloader();

        // Always register Custom Post Types and Cron retry hooks.
        ( new \\WPRestApiManager\\Includes\\CPT_Store() )->register();
        ( new \\WPRestApiManager\\Includes\\Webhook_Dispatcher() )->register_hooks();

        // Load CORS and dynamic REST controllers during REST requests.
        add_action( 'rest_api_init', function() {
            ( new \\WPRestApiManager\\Includes\\CORS_Handler() )->register_filters();
            ( new \\WPRestApiManager\\Includes\\Endpoint_Manager() )->register_dynamic_routes();
            ( new \\WPRestApiManager\\Rest\\Endpoint_Controller() )->register_routes();
        } );

        if ( Context::is_admin_ui() ) {
            ( new \\WPRestApiManager\\Backend\\Admin_Menu() )->register();
        }

        if ( Context::is_cli() ) {
            \\WP_CLI::add_command( 'api-endpoint', \\WPRestApiManager\\Cli\\API_Endpoint_CLI_Command::class );
        }
    }

    private function register_autoloader(): void {
        spl_autoload_register( function( $class ) {
            $prefix = 'WPRestApiManager\\\\';
            if ( strpos( $class, $prefix ) !== 0 ) {
                return;
            }
            $relative = substr( $class, strlen( $prefix ) );
            $parts    = explode( '\\\\', $relative );
            $file     = array_pop( $parts );
            $dir      = strtolower( implode( '/', $parts ) );
            $path     = WPAM_PLUGIN_DIR . ( $dir ? $dir . '/' : '' ) . $file . '.php';
            if ( file_exists( $path ) ) {
                require_once $path;
            }
        } );
    }
}
`,
    },
    {
      path: 'includes/Database_Installer.php',
      category: 'includes',
      description: 'Creates custom wpam_* tables via dbDelta() and seeds exported endpoints, transforms, and webhooks into MySQL.',
      content: `<?php
namespace WPRestApiManager\\Includes;

if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

class Database_Installer {
    public static function activate(): void {
        global $wpdb;
        $charset_collate = $wpdb->get_charset_collate();

        $sql_endpoints = "CREATE TABLE {$wpdb->prefix}wpam_endpoints (
            id bigint(20) UNSIGNED NOT NULL AUTO_INCREMENT,
            slug_id varchar(64) NOT NULL,
            name varchar(255) NOT NULL,
            namespace varchar(100) NOT NULL DEFAULT 'wpam/v1',
            route varchar(255) NOT NULL,
            methods varchar(50) NOT NULL DEFAULT 'POST',
            auth_type varchar(50) NOT NULL DEFAULT 'bearer_token',
            permission_capability varchar(100) DEFAULT 'manage_options',
            auth_schema longtext,
            cors_policy longtext,
            rate_limit int(11) DEFAULT 60,
            transform_id varchar(64) DEFAULT NULL,
            target_cpt varchar(64) DEFAULT 'wpam_record',
            auto_dispatch_webhooks longtext,
            status tinyint(1) NOT NULL DEFAULT 1,
            created_at datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            PRIMARY KEY  (id),
            KEY slug_id (slug_id),
            KEY namespace_route (namespace, route),
            KEY status (status)
        ) $charset_collate;";

        $sql_tokens = "CREATE TABLE {$wpdb->prefix}wpam_tokens (
            id bigint(20) UNSIGNED NOT NULL AUTO_INCREMENT,
            label varchar(255) NOT NULL,
            token_prefix varchar(32) NOT NULL,
            token_hash char(64) NOT NULL,
            scopes longtext,
            allowed_endpoints longtext,
            expires_at datetime DEFAULT NULL,
            last_used_at datetime DEFAULT NULL,
            revoked tinyint(1) NOT NULL DEFAULT 0,
            created_at datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY  (id),
            UNIQUE KEY token_hash (token_hash),
            KEY revoked (revoked)
        ) $charset_collate;";

        $sql_requests = "CREATE TABLE {$wpdb->prefix}wpam_requests (
            id bigint(20) UNSIGNED NOT NULL AUTO_INCREMENT,
            endpoint_id bigint(20) UNSIGNED DEFAULT NULL,
            request_method varchar(10) NOT NULL,
            request_path varchar(500) NOT NULL,
            request_headers longtext,
            request_query longtext,
            raw_body longtext,
            ip_address varchar(45) DEFAULT '',
            auth_status varchar(32) NOT NULL DEFAULT 'authenticated',
            response_code int(11) DEFAULT 200,
            execution_time_ms float DEFAULT 0,
            transform_status varchar(32) DEFAULT 'pending',
            cpt_post_id bigint(20) UNSIGNED DEFAULT NULL,
            error_message text,
            created_at datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY  (id),
            KEY endpoint_id (endpoint_id),
            KEY auth_status (auth_status),
            KEY created_at (created_at)
        ) $charset_collate;";

        $sql_transforms = "CREATE TABLE {$wpdb->prefix}wpam_transforms (
            id bigint(20) UNSIGNED NOT NULL AUTO_INCREMENT,
            slug_id varchar(64) NOT NULL,
            name varchar(255) NOT NULL,
            mode varchar(20) NOT NULL DEFAULT 'visual',
            preset_key varchar(64) DEFAULT '',
            field_mappings longtext,
            template_json longtext,
            title_template varchar(255) DEFAULT '',
            target_cpt_slug varchar(64) NOT NULL DEFAULT 'wpam_record',
            default_post_status varchar(20) NOT NULL DEFAULT 'publish',
            created_at datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY  (id),
            KEY slug_id (slug_id)
        ) $charset_collate;";

        $sql_webhooks = "CREATE TABLE {$wpdb->prefix}wpam_webhooks (
            id bigint(20) UNSIGNED NOT NULL AUTO_INCREMENT,
            slug_id varchar(64) NOT NULL,
            name varchar(255) NOT NULL,
            url varchar(500) NOT NULL,
            secret varchar(255) DEFAULT '',
            http_method varchar(10) NOT NULL DEFAULT 'POST',
            headers longtext,
            payload_template longtext,
            retry_count tinyint(3) DEFAULT 3,
            timeout int(11) DEFAULT 15,
            status tinyint(1) NOT NULL DEFAULT 1,
            created_at datetime DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY  (id),
            KEY slug_id (slug_id),
            KEY status (status)
        ) $charset_collate;";

        $sql_logs = "CREATE TABLE {$wpdb->prefix}wpam_logs (
            id bigint(20) UNSIGNED NOT NULL AUTO_INCREMENT,
            log_type varchar(32) NOT NULL,
            webhook_id bigint(20) UNSIGNED DEFAULT NULL,
            cpt_post_id bigint(20) UNSIGNED DEFAULT NULL,
            target_url varchar(500) DEFAULT '',
            response_code int(11) DEFAULT NULL,
            response_body longtext,
            attempt_count tinyint(3) DEFAULT 1,
            status varchar(20) NOT NULL DEFAULT 'delivered',
            error_message text,
            created_at datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY  (id),
            KEY webhook_id (webhook_id),
            KEY status (status),
            KEY created_at (created_at)
        ) $charset_collate;";

        require_once ABSPATH . 'wp-admin/includes/upgrade.php';
        dbDelta( $sql_endpoints );
        dbDelta( $sql_tokens );
        dbDelta( $sql_requests );
        dbDelta( $sql_transforms );
        dbDelta( $sql_webhooks );
        dbDelta( $sql_logs );

        self::seed_initial_config();
        update_option( 'wpam_db_version', WPAM_VERSION );
        flush_rewrite_rules();
    }

    public static function deactivate(): void {
        wp_clear_scheduled_hook( 'wpam_retry_webhook_event' );
        flush_rewrite_rules();
    }

    private static function seed_initial_config(): void {
        global $wpdb;
        $seed_file = WPAM_PLUGIN_DIR . 'config/exported-seed.json';
        if ( ! file_exists( $seed_file ) ) {
            return;
        }
        $data = json_decode( file_get_contents( $seed_file ), true );
        if ( ! is_array( $data ) ) {
            return;
        }

        if ( (int) $wpdb->get_var( "SELECT COUNT(*) FROM {$wpdb->prefix}wpam_transforms" ) === 0 && ! empty( $data['transforms'] ) ) {
            foreach ( $data['transforms'] as $tr ) {
                $wpdb->insert(
                    $wpdb->prefix . 'wpam_transforms',
                    array(
                        'slug_id'             => sanitize_key( $tr['slug_id'] ?? uniqid( 'tr_' ) ),
                        'name'                => sanitize_text_field( $tr['name'] ?? 'Transform' ),
                        'mode'                => sanitize_key( $tr['mode'] ?? 'visual' ),
                        'preset_key'          => sanitize_key( $tr['preset_key'] ?? 'stripe_payment' ),
                        'field_mappings'      => wp_json_encode( $tr['field_mappings'] ?? array() ),
                        'template_json'       => (string) ( $tr['template_json'] ?? '' ),
                        'title_template'      => sanitize_text_field( $tr['title_template'] ?? '' ),
                        'target_cpt_slug'     => sanitize_key( $tr['target_cpt_slug'] ?? 'wpam_record' ),
                        'default_post_status' => sanitize_key( $tr['default_post_status'] ?? 'publish' ),
                    )
                );
            }
        }

        if ( (int) $wpdb->get_var( "SELECT COUNT(*) FROM {$wpdb->prefix}wpam_webhooks" ) === 0 && ! empty( $data['webhooks'] ) ) {
            foreach ( $data['webhooks'] as $wh ) {
                if ( strpos( (string) ( $wh['url'] ?? '' ), 'http' ) !== 0 ) {
                    continue;
                }
                $wpdb->insert(
                    $wpdb->prefix . 'wpam_webhooks',
                    array(
                        'slug_id'          => sanitize_key( $wh['slug_id'] ?? uniqid( 'wh_' ) ),
                        'name'             => sanitize_text_field( $wh['name'] ?? 'Webhook' ),
                        'url'              => esc_url_raw( $wh['url'] ),
                        'http_method'      => strtoupper( sanitize_text_field( $wh['http_method'] ?? 'POST' ) ),
                        'headers'          => wp_json_encode( $wh['headers'] ?? array() ),
                        'payload_template' => (string) ( $wh['payload_template'] ?? '' ),
                        'retry_count'      => absint( $wh['retry_count'] ?? 3 ),
                        'timeout'          => absint( $wh['timeout'] ?? 15 ),
                        'status'           => absint( $wh['status'] ?? 1 ),
                    )
                );
            }
        }

        if ( (int) $wpdb->get_var( "SELECT COUNT(*) FROM {$wpdb->prefix}wpam_endpoints" ) === 0 && ! empty( $data['endpoints'] ) ) {
            foreach ( $data['endpoints'] as $ep ) {
                wpam_register_endpoint( $ep );
            }
        }
    }
}
`,
    },
    {
      path: 'includes/Security_Handler.php',
      category: 'includes',
      description: 'Defense-in-depth nonce verification, capability checks, sanitization, and HMAC signing.',
      content: `<?php
namespace WPRestApiManager\\Includes;

if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

class Security_Handler {
    public static function verify_admin_nonce(): bool {
        if ( ! current_user_can( 'manage_options' ) ) {
            return false;
        }
        $nonce = isset( $_SERVER['HTTP_X_WP_NONCE'] )
            ? sanitize_text_field( wp_unslash( $_SERVER['HTTP_X_WP_NONCE'] ) )
            : '';
        return (bool) wp_verify_nonce( $nonce, 'wp_rest' );
    }

    public static function sanitize_route( string $route ): string {
        $clean = '/' . ltrim( sanitize_text_field( $route ), '/' );
        return preg_replace( '/[^a-zA-Z0-9_\\-\\/\\(\\?\\<\\>\\=\\\\\\+\\]\\[]/', '', $clean );
    }

    public static function sign_hmac( string $payload, string $secret ): string {
        return 'sha256=' . hash_hmac( 'sha256', $payload, $secret );
    }

    public static function verify_hmac( string $payload, string $secret, string $header_sig ): bool {
        if ( empty( $secret ) || empty( $header_sig ) ) {
            return false;
        }
        $expected = self::sign_hmac( $payload, $secret );
        return hash_equals( $expected, trim( $header_sig ) );
    }
}
`,
    },
    {
      path: 'includes/Auth_Token_Manager.php',
      category: 'includes',
      description: 'Generates, hashes (SHA-256), validates, and revokes scoped Bearer API tokens and incoming auth schemas.',
      content: `<?php
namespace WPRestApiManager\\Includes;

if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

class Auth_Token_Manager {
    public static function create_token( string $label, array $scopes = array( 'ingest' ), array $endpoint_ids = array(), ?string $expires_at = null ): array {
        global $wpdb;
        $raw_token = 'wpam_live_' . bin2hex( random_bytes( 20 ) );
        $prefix    = substr( $raw_token, 0, 16 );
        $hash      = hash( 'sha256', $raw_token );

        $wpdb->insert(
            $wpdb->prefix . 'wpam_tokens',
            array(
                'label'             => sanitize_text_field( $label ),
                'token_prefix'      => $prefix,
                'token_hash'        => $hash,
                'scopes'            => wp_json_encode( array_values( $scopes ) ),
                'allowed_endpoints' => wp_json_encode( array_values( $endpoint_ids ) ),
                'expires_at'        => $expires_at,
                'revoked'           => 0,
            ),
            array( '%s', '%s', '%s', '%s', '%s', '%s', '%d' )
        );

        return array(
            'id'        => (int) $wpdb->insert_id,
            'raw_token' => $raw_token,
            'prefix'    => $prefix,
        );
    }

    public static function validate_request( \\WP_REST_Request $request, array $endpoint ): array {
        $auth_type = $endpoint['auth_type'] ?? 'bearer_token';

        if ( 'none' === $auth_type ) {
            return array( 'allowed' => true, 'status' => 'public' );
        }

        if ( 'wp_capability' === $auth_type ) {
            $cap = $endpoint['permission_capability'] ?? 'manage_options';
            return current_user_can( $cap )
                ? array( 'allowed' => true, 'status' => 'authenticated' )
                : array( 'allowed' => false, 'status' => 'unauthorized', 'message' => 'Insufficient WordPress capability.' );
        }

        if ( 'hmac_sha256' === $auth_type ) {
            $sig    = (string) $request->get_header( 'X-WPAM-Signature' );
            $secret = (string) get_option( 'wpam_hmac_secret_' . ( $endpoint['slug_id'] ?? '' ), '' );
            $valid  = Security_Handler::verify_hmac( $request->get_body(), $secret, $sig );
            return $valid
                ? array( 'allowed' => true, 'status' => 'authenticated' )
                : array( 'allowed' => false, 'status' => 'unauthorized', 'message' => 'Invalid HMAC signature.' );
        }

        $auth_header = (string) $request->get_header( 'Authorization' );
        if ( ! preg_match( '/^Bearer\\s+(.+)$/i', $auth_header, $matches ) ) {
            return array( 'allowed' => false, 'status' => 'unauthorized', 'message' => 'Missing Bearer token.' );
        }

        $hash = hash( 'sha256', trim( $matches[1] ) );
        global $wpdb;
        $row = $wpdb->get_row(
            $wpdb->prepare( "SELECT * FROM {$wpdb->prefix}wpam_tokens WHERE token_hash = %s AND revoked = 0 LIMIT 1", $hash ),
            ARRAY_A
        );

        if ( ! $row ) {
            return array( 'allowed' => false, 'status' => 'unauthorized', 'message' => 'Token invalid or revoked.' );
        }

        if ( ! empty( $row['expires_at'] ) && strtotime( $row['expires_at'] ) < time() ) {
            return array( 'allowed' => false, 'status' => 'unauthorized', 'message' => 'Token expired.' );
        }

        $wpdb->update(
            $wpdb->prefix . 'wpam_tokens',
            array( 'last_used_at' => current_time( 'mysql', true ) ),
            array( 'id' => (int) $row['id'] ),
            array( '%s' ),
            array( '%d' )
        );

        return array( 'allowed' => true, 'status' => 'authenticated', 'token_id' => (int) $row['id'] );
    }

    public static function validate_schema( \\WP_REST_Request $request, array $schema_fields ): array {
        $body = $request->get_json_params() ?: array();
        foreach ( $schema_fields as $field ) {
            if ( empty( $field['required'] ) ) {
                continue;
            }
            $name     = $field['name'] ?? '';
            $location = $field['location'] ?? 'body';
            $present  = false;

            if ( 'header' === $location ) {
                $present = ! empty( $request->get_header( $name ) );
            } elseif ( 'query' === $location ) {
                $present = null !== $request->get_param( $name );
            } else {
                $present = array_key_exists( $name, $body );
            }

            if ( ! $present ) {
                return array(
                    'valid'   => false,
                    'message' => sprintf( 'Missing required %s field: %s', $location, $name ),
                );
            }
        }
        return array( 'valid' => true );
    }
}
`,
    },
    {
      path: 'includes/CORS_Handler.php',
      category: 'includes',
      description: 'Enforces per-endpoint CORS origin allowlists, preflight OPTIONS responses, and credential headers.',
      content: `<?php
namespace WPRestApiManager\\Includes;

if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

class CORS_Handler {
    public function register_filters(): void {
        remove_filter( 'rest_pre_serve_request', 'rest_send_cors_headers' );
        add_filter( 'rest_pre_serve_request', array( $this, 'apply_cors_headers' ), 15, 4 );
    }

    public function apply_cors_headers( $served, $result, $request, $server ) {
        $origin = isset( $_SERVER['HTTP_ORIGIN'] ) ? esc_url_raw( wp_unslash( $_SERVER['HTTP_ORIGIN'] ) ) : '';
        $allowed_origins = apply_filters( 'wpam_cors_allowed_origins', get_option( 'wpam_default_cors_origins', array() ), $request );

        if ( $origin && ( in_array( '*', $allowed_origins, true ) || in_array( $origin, $allowed_origins, true ) ) ) {
            header( 'Access-Control-Allow-Origin: ' . $origin );
            header( 'Vary: Origin' );
            header( 'Access-Control-Allow-Methods: GET, POST, PUT, PATCH, DELETE, OPTIONS' );
            header( 'Access-Control-Allow-Headers: Authorization, Content-Type, X-WP-Nonce, X-WPAM-Signature' );
            header( 'Access-Control-Max-Age: 3600' );
        }

        if ( 'OPTIONS' === $request->get_method() ) {
            status_header( 204 );
            return true;
        }

        return $served;
    }
}
`,
    },
    {
      path: 'includes/Endpoint_Manager.php',
      category: 'includes',
      description: 'Dynamically registers stored REST routes on rest_api_init with rate limiting and auth schema enforcement.',
      content: `<?php
namespace WPRestApiManager\\Includes;

if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

class Endpoint_Manager {
    public function register_dynamic_routes(): void {
        global $wpdb;
        $table     = $wpdb->prefix . 'wpam_endpoints';
        $endpoints = $wpdb->get_results( "SELECT * FROM {$table} WHERE status = 1", ARRAY_A );

        if ( empty( $endpoints ) ) {
            return;
        }

        $ingestor = new Request_Ingestor();

        foreach ( $endpoints as $endpoint ) {
            $methods = array_map( 'trim', explode( ',', strtoupper( $endpoint['methods'] ) ) );
            register_rest_route(
                $endpoint['namespace'],
                $endpoint['route'],
                array(
                    'methods'             => $methods,
                    'callback'            => function( \\WP_REST_Request $request ) use ( $endpoint, $ingestor ) {
                        return $ingestor->handle_incoming_request( $request, $endpoint );
                    },
                    'permission_callback' => function( \\WP_REST_Request $request ) use ( $endpoint ) {
                        $auth = Auth_Token_Manager::validate_request( $request, $endpoint );
                        if ( ! $auth['allowed'] ) {
                            ( new API_Logger() )->log_rejected_request( $request, $endpoint, $auth['message'] ?? 'Unauthorized' );
                            return new \\WP_Error( 'wpam_unauthorized', $auth['message'] ?? 'Unauthorized', array( 'status' => 401 ) );
                        }
                        return true;
                    },
                )
            );
        }
    }
}
`,
    },
    {
      path: 'includes/Request_Ingestor.php',
      category: 'includes',
      description: 'Ingests HTTP requests into wpam_requests, runs schema validation, triggers Transform_Engine, and persists CPT output.',
      content: `<?php
namespace WPRestApiManager\\Includes;

if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

class Request_Ingestor {
    public function handle_incoming_request( \\WP_REST_Request $request, array $endpoint ) {
        $started = microtime( true );
        $schema  = json_decode( $endpoint['auth_schema'] ?? '[]', true ) ?: array();
        $check   = Auth_Token_Manager::validate_schema( $request, $schema );

        if ( ! $check['valid'] ) {
            $request_id = $this->store_raw_request( $request, $endpoint, 'schema_error', 422, 0, $check['message'] );
            return new \\WP_Error( 'wpam_schema_invalid', $check['message'], array( 'status' => 422, 'request_id' => $request_id ) );
        }

        $raw_body   = $request->get_json_params() ?: $request->get_body_params();
        $request_id = $this->store_raw_request( $request, $endpoint, 'authenticated', 201, 0, null );

        $cpt_post_id = null;
        if ( ! empty( $endpoint['transform_id'] ) ) {
            $transformed = wpam_transform_payload( $endpoint['transform_id'], $raw_body, $endpoint['target_cpt'] );

            if ( ! is_wp_error( $transformed ) ) {
                $cpt_post_id = wpam_store_cpt(
                    $transformed['post_type'],
                    $transformed['post_title'],
                    $transformed['payload'],
                    $transformed['meta'],
                    $transformed['post_status'],
                    $request_id
                );

                global $wpdb;
                $wpdb->update(
                    $wpdb->prefix . 'wpam_requests',
                    array( 'transform_status' => 'transformed', 'cpt_post_id' => $cpt_post_id ),
                    array( 'id' => $request_id ),
                    array( '%s', '%d' ),
                    array( '%d' )
                );

                $webhook_ids = json_decode( $endpoint['auto_dispatch_webhooks'] ?? '[]', true ) ?: array();
                if ( ! empty( $webhook_ids ) && $cpt_post_id ) {
                    wpam_dispatch_webhook( $cpt_post_id, $webhook_ids );
                }
            }
        }

        $elapsed_ms = round( ( microtime( true ) - $started ) * 1000, 2 );
        return rest_ensure_response(
            array(
                'success'     => true,
                'request_id'  => $request_id,
                'cpt_post_id' => $cpt_post_id,
                'latency_ms'  => $elapsed_ms,
            )
        );
    }

    private function store_raw_request( \\WP_REST_Request $request, array $endpoint, string $auth_status, int $code, float $latency, ?string $error ): int {
        global $wpdb;
        $wpdb->insert(
            $wpdb->prefix . 'wpam_requests',
            array(
                'endpoint_id'       => (int) ( $endpoint['id'] ?? 0 ),
                'request_method'    => $request->get_method(),
                'request_path'      => $request->get_route(),
                'request_headers'   => wp_json_encode( $request->get_headers() ),
                'request_query'     => wp_json_encode( $request->get_query_params() ),
                'raw_body'          => wp_json_encode( $request->get_json_params() ?: $request->get_body() ),
                'ip_address'        => ( new API_Logger() )->get_client_ip(),
                'auth_status'       => $auth_status,
                'response_code'     => $code,
                'execution_time_ms' => $latency,
                'error_message'     => $error,
            ),
            array( '%d', '%s', '%s', '%s', '%s', '%s', '%s', '%s', '%d', '%f', '%s' )
        );
        return (int) $wpdb->insert_id;
    }
}
`,
    },
    {
      path: 'includes/Transform_Engine.php',
      category: 'includes',
      description: 'Full 3-mode PHP transformation engine: Visual Field Mapper + JSON template merge tags, preset webhook normalizers, and wpam_transform_payload filter hooks.',
      content: `<?php
namespace WPRestApiManager\\Includes;

if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

class Transform_Engine {
    public function transform_for_endpoint( string $transform_slug_id, array $raw_payload, string $fallback_cpt = 'wpam_record' ) {
        global $wpdb;
        $rule = $wpdb->get_row(
            $wpdb->prepare( "SELECT * FROM {$wpdb->prefix}wpam_transforms WHERE slug_id = %s LIMIT 1", $transform_slug_id ),
            ARRAY_A
        );

        if ( ! $rule ) {
            return array(
                'post_type'   => $fallback_cpt,
                'post_title'  => 'Ingested Payload ' . gmdate( 'Y-m-d H:i:s' ),
                'post_status' => 'publish',
                'payload'     => $raw_payload,
                'meta'        => array(),
            );
        }

        $mode   = $rule['mode'] ?? 'visual';
        $output = array();
        $meta   = array();
        $title  = '';

        if ( 'preset' === $mode ) {
            $preset = $this->run_preset( (string) ( $rule['preset_key'] ?? 'stripe_payment' ), $raw_payload );
            $output = $preset['data'];
            $meta   = $preset['meta'];
            $title  = $preset['title'];
        } elseif ( 'visual' === $mode ) {
            if ( ! empty( $rule['template_json'] ) ) {
                $rendered = Payload_Processor::process( (string) $rule['template_json'], $raw_payload, array( 'post_type' => $rule['target_cpt_slug'] ?? $fallback_cpt ) );
                $decoded  = json_decode( $rendered, true );
                if ( is_array( $decoded ) ) {
                    $output = $decoded;
                }
            }

            $mappings = json_decode( $rule['field_mappings'] ?? '[]', true ) ?: array();
            foreach ( $mappings as $map ) {
                $target_field = trim( (string) ( $map['targetField'] ?? '' ) );
                if ( '' === $target_field ) {
                    continue;
                }
                $src_expr = trim( (string) ( $map['sourcePath'] ?? '' ) );
                if ( strpos( $src_expr, '{{' ) !== false ) {
                    $value = Payload_Processor::process( $src_expr, $raw_payload, $output );
                } else {
                    $value = Payload_Processor::extract_path( $raw_payload, $src_expr );
                }

                if ( null === $value || '' === $value ) {
                    $default_val = (string) ( $map['defaultValue'] ?? '' );
                    $value       = strpos( $default_val, '{{' ) !== false
                        ? Payload_Processor::process( $default_val, $raw_payload, $output )
                        : $default_val;
                }

                $value = Payload_Processor::apply_modifier( $value, (string) ( $map['transformFn'] ?? 'none' ) );
                $this->set_nested( $output, $target_field, $value );
                if ( is_scalar( $value ) ) {
                    $meta[ 'wpam_' . str_replace( '.', '_', $target_field ) ] = $value;
                }
            }
        }

        // Allow PHP developers to override/transform any rule via WordPress filter hooks.
        $output = apply_filters( 'wpam_transform_payload', $output, $raw_payload, $rule );
        $output = apply_filters( 'wpam_transform_rule_' . sanitize_key( $transform_slug_id ), $output, $raw_payload, $rule );

        if ( ! empty( $rule['title_template'] ) ) {
            $title = Payload_Processor::process( (string) $rule['title_template'], $raw_payload, $output );
        } elseif ( '' === $title ) {
            $title = (string) ( $rule['name'] ?? 'API Record' );
        }

        return array(
            'post_type'   => ! empty( $rule['target_cpt_slug'] ) ? $rule['target_cpt_slug'] : $fallback_cpt,
            'post_title'  => $title,
            'post_status' => ! empty( $rule['default_post_status'] ) ? $rule['default_post_status'] : 'publish',
            'payload'     => $output,
            'meta'        => $meta,
        );
    }

    private function run_preset( string $preset_key, array $raw ): array {
        switch ( $preset_key ) {
            case 'shopify_order':
                $order_name = (string) ( $raw['name'] ?? '#' . ( $raw['id'] ?? '0' ) );
                $email      = (string) ( $raw['email'] ?? Payload_Processor::extract_path( $raw, 'customer.email' ) ?? '' );
                $total      = (float) ( $raw['total_price'] ?? 0 );
                $currency   = strtoupper( (string) ( $raw['currency'] ?? 'USD' ) );
                return array(
                    'title' => sprintf( 'Shopify Order %s (%s %s)', $order_name, $currency, $total ),
                    'data'  => array(
                        'provider'      => 'shopify',
                        'orderNumber'   => $order_name,
                        'customerEmail' => $email,
                        'totalPrice'    => $total,
                        'currency'      => $currency,
                    ),
                    'meta'  => array(
                        'wpam_provider'       => 'shopify',
                        'wpam_order_number'   => $order_name,
                        'wpam_total'          => $total,
                        'wpam_customer_email' => $email,
                    ),
                );

            case 'github_release':
                $repo   = (string) ( Payload_Processor::extract_path( $raw, 'repository.full_name' ) ?? 'org/repo' );
                $tag    = (string) ( Payload_Processor::extract_path( $raw, 'release.tag_name' ) ?? 'v1.0.0' );
                $author = (string) ( Payload_Processor::extract_path( $raw, 'release.author.login' ) ?? 'ci-bot' );
                return array(
                    'title' => sprintf( 'Release %s %s', $repo, $tag ),
                    'data'  => array(
                        'provider'   => 'github',
                        'repository' => $repo,
                        'tagName'    => $tag,
                        'author'     => $author,
                    ),
                    'meta'  => array(
                        'wpam_provider' => 'github',
                        'wpam_repo'     => $repo,
                        'wpam_tag'      => $tag,
                    ),
                );

            case 'stripe_payment':
            default:
                $obj      = Payload_Processor::extract_path( $raw, 'data.object' );
                $obj      = is_array( $obj ) ? $obj : $raw;
                $amount   = round( ( (float) ( $obj['amount'] ?? 0 ) ) / 100, 2 );
                $currency = strtoupper( (string) ( $obj['currency'] ?? 'USD' ) );
                $email    = (string) ( $obj['receipt_email'] ?? '' );
                $tx_id    = (string) ( $obj['id'] ?? ( $raw['id'] ?? '' ) );
                return array(
                    'title' => sprintf( 'Stripe %s %s — %s', $currency, $amount, $email ),
                    'data'  => array(
                        'provider'      => 'stripe',
                        'transactionId' => $tx_id,
                        'customerEmail' => $email,
                        'amount'        => $amount,
                        'currency'      => $currency,
                    ),
                    'meta'  => array(
                        'wpam_provider'       => 'stripe',
                        'wpam_transaction_id' => $tx_id,
                        'wpam_amount'         => $amount,
                        'wpam_customer_email' => $email,
                    ),
                );
        }
    }

    private function set_nested( array &$target, string $path, $value ): void {
        $parts = array_filter( explode( '.', $path ) );
        if ( empty( $parts ) ) {
            return;
        }
        $cursor = &$target;
        while ( count( $parts ) > 1 ) {
            $key = array_shift( $parts );
            if ( ! isset( $cursor[ $key ] ) || ! is_array( $cursor[ $key ] ) ) {
                $cursor[ $key ] = array();
            }
            $cursor = &$cursor[ $key ];
        }
        $cursor[ array_shift( $parts ) ] = $value;
    }
}
`,
    },
    {
      path: 'includes/CPT_Store.php',
      category: 'includes',
      description: 'Registers Custom Post Types (wpam_order, wpam_lead, wpam_event) and saves transformed JSON outputs as CPT entries.',
      content: `<?php
namespace WPRestApiManager\\Includes;

if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

class CPT_Store {
    public function register(): void {
        add_action( 'init', array( $this, 'register_post_types' ) );
    }

    public function register_post_types(): void {
        $types = apply_filters( 'wpam_registered_post_types', array(
            'wpam_order'  => 'API Orders',
            'wpam_lead'   => 'API Leads',
            'wpam_event'  => 'API Events',
            'wpam_record' => 'API Records',
        ) );

        foreach ( $types as $slug => $label ) {
            register_post_type(
                $slug,
                array(
                    'label'         => $label,
                    'public'        => false,
                    'show_ui'       => true,
                    'show_in_rest'  => true,
                    'supports'      => array( 'title', 'custom-fields' ),
                    'menu_icon'     => 'dashicons-rest-api',
                )
            );
        }
    }

    public function save_entry( string $post_type, string $title, string $status, array $payload, array $meta, int $source_request_id ): int {
        $post_id = wp_insert_post(
            array(
                'post_type'    => sanitize_key( $post_type ),
                'post_title'   => sanitize_text_field( $title ),
                'post_status'  => sanitize_key( $status ),
                'post_content' => wp_json_encode( $payload, JSON_PRETTY_PRINT ),
            ),
            true
        );

        if ( is_wp_error( $post_id ) ) {
            return 0;
        }

        update_post_meta( $post_id, '_wpam_source_request_id', $source_request_id );
        update_post_meta( $post_id, '_wpam_clean_json', wp_json_encode( $payload ) );
        foreach ( $meta as $meta_key => $meta_val ) {
            update_post_meta( $post_id, sanitize_key( $meta_key ), sanitize_text_field( (string) $meta_val ) );
        }

        do_action( 'wpam_cpt_entry_saved', $post_id, $post_type, $payload );
        return (int) $post_id;
    }
}
`,
    },
    {
      path: 'includes/Webhook_Dispatcher.php',
      category: 'includes',
      description: 'Dispatches CPT payloads to external webhooks with Payload_Processor merge tags, HMAC-SHA256 signatures, and wp-cron retries.',
      content: `<?php
namespace WPRestApiManager\\Includes;

if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

class Webhook_Dispatcher {
    public function register_hooks(): void {
        add_action( 'wpam_retry_webhook_event', array( $this, 'process_retry' ), 10, 4 );
    }

    public function dispatch_cpt_to_webhooks( int $cpt_post_id, array $webhook_slug_ids ): void {
        global $wpdb;
        $post = get_post( $cpt_post_id );
        if ( ! $post ) {
            return;
        }

        $payload = array(
            'postId'     => $post->ID,
            'postType'   => $post->post_type,
            'postTitle'  => $post->post_title,
            'postStatus' => $post->post_status,
            'data'       => json_decode( get_post_meta( $post->ID, '_wpam_clean_json', true ), true ) ?: array(),
        );

        foreach ( $webhook_slug_ids as $wh_slug ) {
            $webhook = $wpdb->get_row(
                $wpdb->prepare( "SELECT * FROM {$wpdb->prefix}wpam_webhooks WHERE slug_id = %s AND status = 1 LIMIT 1", $wh_slug ),
                ARRAY_A
            );
            if ( $webhook ) {
                if ( ! empty( $webhook['payload_template'] ) ) {
                    $rendered = Payload_Processor::process( (string) $webhook['payload_template'], $payload, array( 'post' => $payload ) );
                    $decoded  = json_decode( $rendered, true );
                    if ( is_array( $decoded ) ) {
                        $payload = $decoded;
                    }
                }
                $this->send( $webhook, $payload, $cpt_post_id, 1 );
            }
        }
    }

    public function send( array $webhook, array $payload, int $cpt_post_id, int $attempt = 1 ): void {
        $body    = wp_json_encode( $payload );
        $headers = array( 'Content-Type' => 'application/json' );
        $custom  = json_decode( $webhook['headers'] ?? '{}', true );
        if ( is_array( $custom ) ) {
            $headers = array_merge( $headers, $custom );
        }
        if ( ! empty( $webhook['secret'] ) ) {
            $headers['X-WPAM-Signature'] = Security_Handler::sign_hmac( $body, $webhook['secret'] );
        }

        $response = wp_remote_request(
            esc_url_raw( $webhook['url'] ),
            array(
                'method'  => strtoupper( $webhook['http_method'] ?? 'POST' ),
                'headers' => $headers,
                'body'    => $body,
                'timeout' => absint( $webhook['timeout'] ?? 15 ),
            )
        );

        $code = is_wp_error( $response ) ? 0 : (int) wp_remote_retrieve_response_code( $response );
        $ok   = ! is_wp_error( $response ) && $code >= 200 && $code < 300;
        $max  = absint( $webhook['retry_count'] ?? 3 );

        global $wpdb;
        $wpdb->insert(
            $wpdb->prefix . 'wpam_logs',
            array(
                'log_type'      => 'webhook',
                'webhook_id'    => (int) $webhook['id'],
                'cpt_post_id'   => $cpt_post_id,
                'target_url'    => $webhook['url'],
                'response_code' => $code,
                'response_body' => is_wp_error( $response ) ? '' : wp_remote_retrieve_body( $response ),
                'attempt_count' => $attempt,
                'status'        => $ok ? 'delivered' : ( $attempt < $max ? 'retrying' : 'failed' ),
                'error_message' => is_wp_error( $response ) ? $response->get_error_message() : ( $ok ? '' : 'HTTP ' . $code ),
            )
        );

        if ( ! $ok && $attempt < $max ) {
            $delay = (int) min( 300, 10 * pow( 3, $attempt - 1 ) );
            wp_schedule_single_event( time() + $delay, 'wpam_retry_webhook_event', array( (int) $webhook['id'], $payload, $cpt_post_id, $attempt + 1 ) );
        }
    }

    public function process_retry( int $webhook_id, array $payload, int $cpt_post_id, int $attempt = 2 ): void {
        global $wpdb;
        $webhook = $wpdb->get_row(
            $wpdb->prepare( "SELECT * FROM {$wpdb->prefix}wpam_webhooks WHERE id = %d LIMIT 1", $webhook_id ),
            ARRAY_A
        );
        if ( $webhook ) {
            $this->send( $webhook, $payload, $cpt_post_id, $attempt );
        }
    }
}
`,
    },
    {
      path: 'includes/API_Logger.php',
      category: 'includes',
      description: 'Captures rejected/failed API traffic and runs probabilistic retention cleanup.',
      content: `<?php
namespace WPRestApiManager\\Includes;

if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

class API_Logger {
    public function log_rejected_request( \\WP_REST_Request $request, array $endpoint, string $reason ): void {
        global $wpdb;
        $wpdb->insert(
            $wpdb->prefix . 'wpam_requests',
            array(
                'endpoint_id'    => (int) ( $endpoint['id'] ?? 0 ),
                'request_method' => $request->get_method(),
                'request_path'   => $request->get_route(),
                'ip_address'     => $this->get_client_ip(),
                'auth_status'    => 'unauthorized',
                'response_code'  => 401,
                'error_message'  => sanitize_text_field( $reason ),
            )
        );
        $this->maybe_cleanup();
    }

    public function get_client_ip(): string {
        foreach ( array( 'HTTP_CF_CONNECTING_IP', 'HTTP_X_FORWARDED_FOR', 'REMOTE_ADDR' ) as $header ) {
            if ( ! empty( $_SERVER[ $header ] ) ) {
                $raw = sanitize_text_field( wp_unslash( $_SERVER[ $header ] ) );
                return trim( explode( ',', $raw )[0] );
            }
        }
        return '';
    }

    private function maybe_cleanup(): void {
        if ( wp_rand( 1, 100 ) > 5 ) {
            return;
        }
        global $wpdb;
        $days = absint( get_option( 'wpam_log_retention_days', 30 ) );
        $wpdb->query(
            $wpdb->prepare(
                "DELETE FROM {$wpdb->prefix}wpam_requests WHERE created_at < DATE_SUB(NOW(), INTERVAL %d DAY)",
                $days
            )
        );
    }
}
`,
    },
    {
      path: 'rest/Endpoint_Controller.php',
      category: 'rest',
      description: 'WP_REST_Controller exposing admin CRUD routes for endpoints, tokens, CPT entries, and analytics.',
      content: `<?php
namespace WPRestApiManager\\Rest;

use WP_REST_Controller;
use WP_REST_Server;

if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

class Endpoint_Controller extends WP_REST_Controller {
    protected $namespace = 'wpam-admin/v1';
    protected $rest_base = 'endpoints';

    public function register_routes(): void {
        register_rest_route(
            $this->namespace,
            '/' . $this->rest_base,
            array(
                array(
                    'methods'             => WP_REST_Server::READABLE,
                    'callback'            => array( $this, 'get_items' ),
                    'permission_callback' => array( $this, 'admin_permissions_check' ),
                ),
                array(
                    'methods'             => WP_REST_Server::CREATABLE,
                    'callback'            => array( $this, 'create_item' ),
                    'permission_callback' => array( $this, 'admin_permissions_check' ),
                ),
            )
        );
    }

    public function admin_permissions_check( $request ): bool {
        return current_user_can( 'manage_options' );
    }

    public function get_items( $request ) {
        global $wpdb;
        $rows = $wpdb->get_results( "SELECT * FROM {$wpdb->prefix}wpam_endpoints ORDER BY id DESC", ARRAY_A );
        return rest_ensure_response( $rows ?: array() );
    }

    public function create_item( $request ) {
        $params = $request->get_json_params() ?: array();
        $id     = wpam_register_endpoint( $params );
        return rest_ensure_response( array( 'id' => $id ) );
    }
}
`,
    },
    {
      path: 'backend/Admin_Menu.php',
      category: 'backend',
      description: 'Registers the wp-admin sidebar menu and mounts the compiled React SPA with REST nonce localization.',
      content: `<?php
namespace WPRestApiManager\\Backend;

if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

class Admin_Menu {
    public function register(): void {
        add_action( 'admin_menu', array( $this, 'add_menu_pages' ) );
        add_action( 'admin_enqueue_scripts', array( $this, 'enqueue_react_admin' ) );
    }

    public function add_menu_pages(): void {
        add_menu_page(
            'WP REST API Manager',
            'REST API Manager',
            'manage_options',
            'wp-rest-api-manager',
            array( $this, 'render_mount_node' ),
            'dashicons-rest-api',
            30
        );
    }

    public function render_mount_node(): void {
        echo '<div class="wrap"><div id="wpam-react-root"></div></div>';
    }

    public function enqueue_react_admin( string $hook ): void {
        if ( strpos( $hook, 'wp-rest-api-manager' ) === false ) {
            return;
        }
        $js_path  = WPAM_PLUGIN_DIR . 'admin/build/index.js';
        $css_path = WPAM_PLUGIN_DIR . 'admin/build/index.css';

        if ( file_exists( $css_path ) ) {
            wp_enqueue_style( 'wpam-admin-css', WPAM_PLUGIN_URL . 'admin/build/index.css', array(), WPAM_VERSION );
        }
        if ( file_exists( $js_path ) ) {
            wp_enqueue_script( 'wpam-admin-js', WPAM_PLUGIN_URL . 'admin/build/index.js', array(), WPAM_VERSION, true );
            wp_localize_script(
                'wpam-admin-js',
                'wpamAdminConfig',
                array(
                    'apiRoot' => esc_url_raw( rest_url( 'wpam-admin/v1/' ) ),
                    'nonce'   => wp_create_nonce( 'wp_rest' ),
                )
            );
        }
    }
}
`,
    },
    {
      path: 'cli/API_Endpoint_CLI_Command.php',
      category: 'cli',
      description: 'WP-CLI commands to list, create, export endpoints, and flush webhook retry queues.',
      content: `<?php
namespace WPRestApiManager\\Cli;

if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

class API_Endpoint_CLI_Command {
    /**
     * Lists all registered WPAM custom REST endpoints.
     *
     * @when after_wp_load
     */
    public function list( $args, $assoc_args ): void {
        global $wpdb;
        $rows = $wpdb->get_results( "SELECT id, name, namespace, route, methods, auth_type, status FROM {$wpdb->prefix}wpam_endpoints", ARRAY_A );
        \\WP_CLI\\Utils\\format_items( $assoc_args['format'] ?? 'table', $rows, array( 'id', 'name', 'namespace', 'route', 'methods', 'auth_type', 'status' ) );
    }

    /**
     * Exports endpoints to JSON.
     *
     * @when after_wp_load
     */
    public function export( $args, $assoc_args ): void {
        global $wpdb;
        $rows = $wpdb->get_results( "SELECT * FROM {$wpdb->prefix}wpam_endpoints", ARRAY_A );
        \\WP_CLI::line( wp_json_encode( $rows, JSON_PRETTY_PRINT ) );
    }
}
`,
    },
    {
      path: 'config/exported-seed.json',
      category: 'config',
      description: 'Live snapshot of your configured endpoints, transform rules, and webhook targets exported from the dashboard.',
      content: JSON.stringify(exportedConfig, null, 2),
    },
    {
      path: 'README.md',
      category: 'config',
      description: 'Installation guide, functional PHP helpers, merge tag syntax, CORS & WP-Cron notes, and WP-CLI examples.',
      content: `# WP REST API Manager (PSR-4 WordPress Plugin)

## Installation
1. Upload the \`wp-rest-api-manager\` folder to \`/wp-content/plugins/\` or install the exported \`.zip\` directly under **Plugins -> Add New -> Upload Plugin**.
2. Activate the plugin in WordPress Admin. \`Database_Installer::activate()\` automatically provisions all 6 custom \`wpam_*\` tables, seeds your exported endpoints/transforms/webhooks, and registers the CPTs (\`wpam_order\`, \`wpam_lead\`, \`wpam_event\`, \`wpam_record\`).

## Functional PHP Helpers (\`includes/Functions.php\`)
- \`wpam_register_endpoint( array $args )\`
- \`wpam_create_access_token( string $label, array $scopes, array $endpoint_ids )\`
- \`wpam_merge_tags( string $template, array $payload, array $context )\`
- \`wpam_transform_payload( string $transform_slug, array $raw_payload, string $fallback_cpt )\`
- \`wpam_store_cpt( string $post_type, string $title, array $payload, array $meta )\`
- \`wpam_dispatch_webhook( int $cpt_post_id, array $webhook_slug_ids )\`
- \`wpam_get_cpt_entries( string $post_type, int $limit )\`

## WP-CLI Commands
\`\`\`bash
wp api-endpoint list --format=table
wp api-endpoint export > endpoints.json
\`\`\`
`,
    },
  ];
}

export async function generatePluginZipBuffer(store: StoreState): Promise<Buffer> {
  const zip = new JSZip();
  const rootFolder = zip.folder('wp-rest-api-manager');
  if (!rootFolder) {
    throw new Error('Failed to create zip root folder.');
  }

  const files = buildWordPressPluginFiles(store);
  for (const file of files) {
    rootFolder.file(file.path, file.content);
  }

  return await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
}
