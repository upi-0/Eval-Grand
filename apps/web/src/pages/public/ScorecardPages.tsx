import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router';
import { Building2, Search } from 'lucide-react';
import { CivicReportCard } from '../../components/civic/CivicReportCard';
import { normalizeAuthoritySlug, normalizeProvinceSlug } from '../../lib/slugs';
import { projectPublicCase } from '../../lib/visibility';
import { useCore } from '../../store/coreStore';

export function ScorecardPage() {
  const { prov_name } = useParams();
  const { scorecardRows } = useCore();
  const [q, setQ] = useState('');
  const [sortBy, setSortBy] = useState<'total' | 'substantive' | 'overdue'>('total');

  const filtered = useMemo(() => {
    const query = q.trim().toLowerCase();
    const list = scorecardRows.filter((row) => {
      if (prov_name) {
        const matchesProv = row.provinces.some((p) => normalizeProvinceSlug(p) === prov_name);
        if (!matchesProv) return false;
      }
      if (query && !row.authority_name.toLowerCase().includes(query)) return false;
      return true;
    });
    return [...list].sort((a, b) => {
      if (sortBy === 'substantive') return b.substantive_rate - a.substantive_rate;
      if (sortBy === 'overdue') return b.overdue_count - a.overdue_count;
      return b.total_cases - a.total_cases;
    });
  }, [scorecardRows, prov_name, q, sortBy]);

  return (
    <div className="eg-container" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <nav aria-label="Breadcrumb" style={{ fontSize: 12.5, color: 'var(--color-text-secondary)' }}>
        <Link to="/">Beranda</Link>
        {prov_name && (
          <>
            {' '}<span>›</span> <Link to={`/p/${prov_name}`}>{prov_name.replace(/-/g, ' ')}</Link>
          </>
        )}{' '}
        <span>›</span> <strong>Public SLA Scorecard</strong>
      </nav>

      <div>
        <h1 style={{ fontSize: 24, fontWeight: 800 }}>Public SLA Scorecard &amp; Kinerja Instansi</h1>
        <p style={{ margin: '6px 0 0', fontSize: 13.5, color: 'var(--color-text-secondary)' }}>
          Perbandingan transparansi tindak lanjut OPD dan APH berdasarkan respon substantif, flag respon normatif, dan keterlambatan SLA.
        </p>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ position: 'relative', flex: '1 1 280px', maxWidth: 420 }}>
          <Search
            size={15}
            strokeWidth={1.75}
            style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)', color: 'var(--color-text-muted)' }}
          />
          <input
            type="search"
            className="eg-input"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Cari nama instansi (mis. BPBD, DSDABM, Polrestabes)..."
            style={{ paddingLeft: 34 }}
          />
        </div>
        <select
          className="eg-select"
          style={{ width: 'auto' }}
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
          aria-label="Urutkan scorecard"
        >
          <option value="total">Urutkan: Total Kasus Terbanyak</option>
          <option value="substantive">Urutkan: Respon Substantif Tertinggi</option>
          <option value="overdue">Urutkan: Overdue SLA Terbanyak</option>
        </select>
      </div>

      <div className="eg-table-wrap">
        <table className="eg-table">
          <thead>
            <tr>
              <th>Instansi (OPD / APH)</th>
              <th>Total Kasus</th>
              <th>Substantif (%)</th>
              <th>Respon Normatif</th>
              <th>Overdue SLA</th>
              <th>Median Respon</th>
              <th>Proporsi Kinerja</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((row) => {
              const subPct = Math.round((row.substantive_count / Math.max(1, row.total_cases)) * 100);
              const normPct = Math.round((row.normative_count / Math.max(1, row.total_cases)) * 100);
              const overPct = Math.round((row.overdue_count / Math.max(1, row.total_cases)) * 100);
              return (
                <tr key={row.authority_slug}>
                  <td>
                    <Link
                      to={`/scorecard/${row.authority_slug}`}
                      style={{ fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 6 }}
                    >
                      <Building2 size={14} strokeWidth={1.75} />
                      {row.authority_name}
                    </Link>
                  </td>
                  <td className="eg-mono" style={{ fontWeight: 600 }}>{row.total_cases}</td>
                  <td className="eg-mono" style={{ color: 'var(--eg-teal-ink)', fontWeight: 600 }}>
                    {row.substantive_rate}%
                  </td>
                  <td className="eg-mono" style={{ color: row.normative_count > 0 ? 'var(--eg-warning-ink)' : 'var(--color-text-secondary)' }}>
                    {row.normative_count}
                  </td>
                  <td className="eg-mono" style={{ color: row.overdue_count > 0 ? 'var(--eg-error-ink)' : 'var(--color-text-secondary)', fontWeight: row.overdue_count > 0 ? 700 : 400 }}>
                    {row.overdue_count}
                  </td>
                  <td className="eg-mono">{row.median_response_hours} jam</td>
                  <td>
                    <div
                      title={`Substantif ${subPct}% · Normatif ${normPct}% · Overdue ${overPct}%`}
                      style={{
                        width: 110,
                        height: 8,
                        borderRadius: 9999,
                        background: 'var(--color-background-muted)',
                        overflow: 'hidden',
                        display: 'flex',
                      }}
                    >
                      <div style={{ width: `${subPct}%`, background: 'var(--color-success)' }} />
                      <div style={{ width: `${normPct}%`, background: 'var(--color-warning)' }} />
                      <div style={{ width: `${overPct}%`, background: 'var(--color-error)' }} />
                    </div>
                  </td>
                </tr>
              );
            })}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={7} style={{ textAlign: 'center', padding: 24, color: 'var(--color-text-secondary)' }}>
                  Tidak ada instansi yang cocok dengan pencarian.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function AuthorityProfilePage() {
  const { authority_slug = '' } = useParams();
  const { state, scorecardRows } = useCore();

  const row = scorecardRows.find((r) => r.authority_slug === authority_slug);
  const assignedCases = useMemo(() => {
    return state.cases
      .filter(
        (c) =>
          c.payload.validations.second.publishing_decision === 'auto_publish' &&
          c.payload.validations.second.authorities.some(
            (a) => normalizeAuthoritySlug(a.name) === authority_slug,
          ),
      )
      .map(projectPublicCase)
      .sort((a, b) => b.priority_score - a.priority_score);
  }, [state.cases, authority_slug]);

  return (
    <div className="eg-container" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <nav aria-label="Breadcrumb" style={{ fontSize: 12.5, color: 'var(--color-text-secondary)' }}>
        <Link to="/">Beranda</Link> <span>›</span> <Link to="/scorecard">Scorecard SLA</Link> <span>›</span>{' '}
        <strong>{row?.authority_name || authority_slug}</strong>
      </nav>

      <div>
        <h1 style={{ fontSize: 24, fontWeight: 800 }}>{row?.authority_name || authority_slug}</h1>
        <div style={{ fontSize: 13.5, color: 'var(--color-text-secondary)' }}>
          Profil akuntabilitas publik dan daftar laporan warga yang dirutekan ke instansi ini.
        </div>
      </div>

      {row && (
        <div className="eg-kpi-strip">
          <div className="eg-kpi-cell">
            <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>Total Kasus Tertuju</div>
            <div className="eg-mono" style={{ fontSize: 22, fontWeight: 700 }}>{row.total_cases}</div>
          </div>
          <div className="eg-kpi-cell">
            <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>Respon Substantif</div>
            <div className="eg-mono" style={{ fontSize: 22, fontWeight: 700, color: 'var(--eg-teal-ink)' }}>
              {row.substantive_rate}%
            </div>
          </div>
          <div className="eg-kpi-cell">
            <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>Flag Normatif</div>
            <div className="eg-mono" style={{ fontSize: 22, fontWeight: 700, color: 'var(--eg-warning-ink)' }}>
              {row.normative_count}
            </div>
          </div>
          <div className="eg-kpi-cell">
            <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>Overdue SLA</div>
            <div className="eg-mono" style={{ fontSize: 22, fontWeight: 700, color: 'var(--eg-error-ink)' }}>
              {row.overdue_count}
            </div>
          </div>
        </div>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <h2 style={{ fontSize: 17, fontWeight: 700 }}>Daftar Kasus Publik ({assignedCases.length})</h2>
        <div className="eg-ledger-list">
          {assignedCases.map((item) => (
            <CivicReportCard key={item.report_id} item={item} />
          ))}
        </div>
      </div>
    </div>
  );
}
