-- Custom SQL migration: immutable core.audit_logs trigger & core.v_authority_scorecard view

CREATE OR REPLACE FUNCTION core.prevent_audit_log_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION 'core.audit_logs is immutable and append-only (% blocked)', TG_OP;
END;
$$;
--> statement-breakpoint

DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON core.audit_logs;
--> statement-breakpoint

CREATE TRIGGER trg_audit_logs_immutable
    BEFORE UPDATE OR DELETE ON core.audit_logs
    FOR EACH ROW
    EXECUTE FUNCTION core.prevent_audit_log_mutation();
--> statement-breakpoint

CREATE OR REPLACE VIEW core.v_authority_scorecard AS
WITH per_report_authority AS (
    SELECT
        ra.authority_id,
        r.id                                                          AS report_id,
        r.regency_id,
        r.sla_status,
        COALESCE(r.published_at, r.created_at)                        AS sla_start_at,
        BOOL_OR(resp.audit_is_substantive)                            AS has_substantive_reply,
        COUNT(resp.id)                                                AS reply_count,
        MIN(resp.created_at)                                          AS first_reply_at
    FROM core.report_authorities ra
    JOIN core.reports r
      ON r.id = ra.report_id
     AND r.publishing_decision = 'auto_publish'
    LEFT JOIN core.official_responses resp
      ON resp.report_id = r.id
     AND resp.authority_id = ra.authority_id
     AND resp.audit_status = 'completed'
    GROUP BY ra.authority_id, r.id, r.regency_id, r.sla_status, COALESCE(r.published_at, r.created_at)
),
authority_regs AS (
    SELECT
        ar.authority_id,
        ARRAY_AGG(DISTINCT rg.slug ORDER BY rg.slug) AS regency_slugs,
        ARRAY_AGG(
            DISTINCT (CASE rg.regency_type WHEN 'KOTA' THEN 'Kota ' ELSE 'Kabupaten ' END || rg.name)
            ORDER BY (CASE rg.regency_type WHEN 'KOTA' THEN 'Kota ' ELSE 'Kabupaten ' END || rg.name)
        ) AS regency_names
    FROM core.authority_regencies ar
    JOIN core.regencies rg ON rg.id = ar.regency_id
    GROUP BY ar.authority_id
)
SELECT
    a.id                                                              AS authority_id,
    a.slug                                                            AS authority_slug,
    a.name                                                            AS authority_name,
    a.authority_type,
    COALESCE(ar.regency_slugs, '{}')                                  AS regency_slugs,
    COALESCE(ar.regency_names, '{}')                                  AS regency_names,
    COUNT(pra.report_id)                                              AS total_cases,
    COUNT(pra.report_id) FILTER (
        WHERE pra.has_substantive_reply IS TRUE
    )                                                                 AS substantive_count,
    COUNT(pra.report_id) FILTER (
        WHERE COALESCE(pra.has_substantive_reply, FALSE) = FALSE
          AND (pra.reply_count > 0 OR pra.sla_status = 'normative')
    )                                                                 AS normative_count,
    COUNT(pra.report_id) FILTER (
        WHERE pra.sla_status = 'overdue'
    )                                                                 AS overdue_count,
    COUNT(pra.report_id) FILTER (
        WHERE pra.sla_status = 'resolved'
    )                                                                 AS resolved_count,
    COUNT(pra.report_id) FILTER (
        WHERE pra.sla_status = 'disputed'
    )                                                                 AS disputed_count,
    COALESCE(
        ROUND(
            (
                COUNT(pra.report_id) FILTER (WHERE pra.has_substantive_reply IS TRUE)::NUMERIC
                / NULLIF(COUNT(pra.report_id), 0)
            ) * 100.0,
            2
        ),
        0.00
    )                                                                 AS substantive_rate,
    ROUND(
        (
            PERCENTILE_CONT(0.5) WITHIN GROUP (
                ORDER BY GREATEST(
                    0.0,
                    EXTRACT(EPOCH FROM (pra.first_reply_at - pra.sla_start_at)) / 3600.0
                )
            ) FILTER (WHERE pra.first_reply_at IS NOT NULL)
        )::NUMERIC,
        2
    )                                                                 AS median_response_hours
FROM core.authorities a
LEFT JOIN per_report_authority pra ON pra.authority_id = a.id
LEFT JOIN authority_regs ar        ON ar.authority_id = a.id
WHERE a.is_active = TRUE
GROUP BY a.id, a.slug, a.name, a.authority_type, ar.regency_slugs, ar.regency_names;
