'use client'

/**
 * AI Insights — Sales Intelligence
 *
 * Replaces the demo insights page with real data derived from:
 *  - policy_evaluations  (lead-level agent decisions)
 *  - audit_logs          (API activity)
 *  - ai_policies         (policy execution counts)
 *
 * No hardcoded numbers.  When source data is absent the page says so.
 */

import { useState, useEffect, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { motion, AnimatePresence } from 'framer-motion'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { CardWatermark } from '@/components/ui/card-watermark'
import { Icons } from '@/components/ui/icons'
import { apiClient } from '@/lib/api-client'

// ============================================================================
// Types — mirror the backend schemas exactly
// ============================================================================

interface InsightEvidence {
  [key: string]: unknown
}

interface InsightRecord {
  id: number
  analysis_run_id: string
  insight_category: string   // high_intent | buying_group | rep_capacity | duplicate_lead | consent_anomaly
  insight_type: string       // pattern | anomaly | recommendation | trend | alert
  severity: string           // critical | warning | info
  confidence: number | null
  title: string
  description: string
  recommended_action: string | null
  evidence: InsightEvidence | null
  generated_at: string
}

interface InsightRun {
  id: string
  started_at: string
  completed_at: string | null
  triggered_by: string | null
  policy_evaluations_scanned: number | null
  audit_logs_scanned: number | null
  insights_generated: number | null
  critical_count: number | null
  warning_count: number | null
  info_count: number | null
  error_message: string | null
  success: boolean
}

interface InsightsResponse {
  insights: InsightRecord[]
  latest_run: InsightRun | null
  total: number
  critical_count: number
  warning_count: number
  info_count: number
}

// ============================================================================
// Severity / Category config
// ============================================================================

const SEVERITY_CONFIG: Record<string, {
  bg: string; border: string; iconBg: string; iconColor: string
  badge: string; icon: typeof Icons.alertCircle
}> = {
  critical: {
    bg: 'bg-red-50', border: 'border-red-200', iconBg: 'bg-red-100',
    iconColor: 'text-red-600', badge: 'bg-red-100 text-red-700', icon: Icons.alertCircle,
  },
  warning: {
    bg: 'bg-amber-50', border: 'border-amber-200', iconBg: 'bg-amber-100',
    iconColor: 'text-amber-600', badge: 'bg-amber-100 text-amber-700', icon: Icons.alertTriangle,
  },
  info: {
    bg: 'bg-blue-50', border: 'border-blue-200', iconBg: 'bg-blue-100',
    iconColor: 'text-blue-600', badge: 'bg-blue-100 text-blue-700', icon: Icons.info,
  },
}

const CATEGORY_CONFIG: Record<string, { label: string; icon: typeof Icons.activity; color: string }> = {
  high_intent:      { label: 'High Intent',     icon: Icons.trendingUp,   color: 'text-emerald-600' },
  buying_group:     { label: 'Buying Group',    icon: Icons.users,        color: 'text-purple-600'  },
  rep_capacity:     { label: 'Rep Capacity',    icon: Icons.activity,     color: 'text-amber-600'   },
  duplicate_lead:   { label: 'Duplicate Lead',  icon: Icons.copy,         color: 'text-blue-600'    },
  consent_anomaly:  { label: 'Consent',         icon: Icons.shield,       color: 'text-red-600'     },
}

const FILTER_OPTIONS = [
  { id: 'all',             label: 'All' },
  { id: 'critical',        label: 'Critical' },
  { id: 'warning',         label: 'Warning' },
  { id: 'info',            label: 'Info' },
  { id: 'high_intent',     label: 'High Intent' },
  { id: 'buying_group',    label: 'Buying Group' },
  { id: 'rep_capacity',    label: 'Capacity' },
  { id: 'duplicate_lead',  label: 'Duplicate' },
  { id: 'consent_anomaly', label: 'Consent' },
]

// ============================================================================
// Helpers
// ============================================================================

function fmtTs(ts: string) {
  return new Date(ts).toLocaleString('en-US', {
    month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
  })
}

function fmtConfidence(c: number | null) {
  if (c == null) return null
  return `${Math.round(c * 100)}%`
}

// ============================================================================
// Evidence Panel — shows raw evidence for an insight
// ============================================================================

function EvidencePanel({ evidence }: { evidence: InsightEvidence }) {
  return (
    <div className="mt-3 rounded-lg bg-gray-900 p-3 text-xs font-mono overflow-x-auto max-h-60 overflow-y-auto">
      <pre className="text-green-400 whitespace-pre-wrap break-words">
        {JSON.stringify(evidence, null, 2)}
      </pre>
    </div>
  )
}

// ============================================================================
// Insight Card component
// ============================================================================

function InsightCard({ insight }: { insight: InsightRecord }) {
  const [showEvidence, setShowEvidence] = useState(false)
  const router = useRouter()
  const sev = SEVERITY_CONFIG[insight.severity] ?? SEVERITY_CONFIG.info
  const cat = CATEGORY_CONFIG[insight.insight_category]
  const SevIcon = sev.icon
  const CatIcon = cat?.icon ?? Icons.activity
  const conf = fmtConfidence(insight.confidence)

  const handleAction = () => {
    if (insight.insight_category === 'consent_anomaly' || insight.insight_category === 'rep_capacity') {
      router.push('/workbench')
    } else if (insight.insight_category === 'duplicate_lead') {
      router.push('/workbench')
    } else {
      router.push('/ai/policies')
    }
  }

  return (
    <div className={cn(
      'rounded-xl border p-4 transition-all duration-200 hover:shadow-md',
      sev.bg, sev.border,
    )}>
      <div className="flex gap-3">
        {/* Severity icon */}
        <div className={cn('flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg', sev.iconBg)}>
          <SevIcon className={cn('h-5 w-5', sev.iconColor)} strokeWidth={1.5} />
        </div>

        <div className="flex-1 min-w-0">
          {/* Header row */}
          <div className="flex items-start justify-between gap-2 flex-wrap">
            <div className="space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h4 className="font-semibold text-foreground text-sm">{insight.title}</h4>
                <span className={cn('rounded-full px-2 py-0.5 text-[10px] font-bold uppercase', sev.badge)}>
                  {insight.severity}
                </span>
                {conf && (
                  <span className="text-xs text-muted-foreground">{conf} confident</span>
                )}
              </div>
              <div className="flex items-center gap-2">
                {cat && <CatIcon className={cn('h-3.5 w-3.5', cat.color)} strokeWidth={1.5} />}
                {cat && <span className="text-xs text-muted-foreground">{cat.label}</span>}
                <span className="text-xs text-muted-foreground">·</span>
                <span className="text-xs text-muted-foreground">{fmtTs(insight.generated_at)}</span>
              </div>
            </div>
          </div>

          {/* Description */}
          <p className="mt-2 text-sm text-muted-foreground leading-relaxed">{insight.description}</p>

          {/* Recommended action */}
          {insight.recommended_action && (
            <div className="mt-2 flex items-start gap-1.5">
              <Icons.lightbulb className="h-3.5 w-3.5 text-brand-cornflower mt-0.5 flex-shrink-0" strokeWidth={1.5} />
              <p className="text-xs text-brand-navy font-medium">{insight.recommended_action}</p>
            </div>
          )}

          {/* Action row */}
          <div className="mt-3 flex items-center gap-2 flex-wrap">
            {insight.evidence && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowEvidence(v => !v)}
                className="h-7 text-xs"
              >
                <Icons.search className="mr-1.5 h-3 w-3" />
                {showEvidence ? 'Hide' : 'View'} Evidence
              </Button>
            )}
            <Button variant="default" size="sm" onClick={handleAction} className="h-7 text-xs">
              <Icons.arrowRight className="mr-1.5 h-3 w-3" />
              Take Action
            </Button>
          </div>

          {/* Evidence panel */}
          {showEvidence && insight.evidence && (
            <EvidencePanel evidence={insight.evidence} />
          )}
        </div>
      </div>
    </div>
  )
}

// ============================================================================
// Empty state
// ============================================================================

function EmptyState({ onAnalyze, isAnalyzing }: { onAnalyze: () => void; isAnalyzing: boolean }) {
  return (
    <Card className="relative overflow-hidden">
      <CardWatermark opacity={3} />
      <CardContent className="relative z-10 flex flex-col items-center justify-center py-20 text-center">
        <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-cornflower/20 to-brand-purple/20">
          <Icons.activity className="h-8 w-8 text-brand-cornflower" strokeWidth={1.5} />
        </div>
        <h3 className="font-semibold text-brand-navy text-lg">No insights yet</h3>
        <p className="mt-2 max-w-sm text-sm text-muted-foreground">
          Click <strong>Run Analysis</strong> to generate real sales intelligence insights
          from your operational data (policy evaluations, agent runs, lead activity).
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          Insights are derived from <code className="bg-gray-100 px-1 rounded">policy_evaluations</code> and{' '}
          <code className="bg-gray-100 px-1 rounded">audit_logs</code> — no fake data is used.
        </p>
        <Button variant="gradient" className="mt-6" onClick={onAnalyze} disabled={isAnalyzing}>
          {isAnalyzing
            ? <><Icons.loader className="mr-2 h-4 w-4 animate-spin" />Analyzing…</>
            : <><Icons.sparkles className="mr-2 h-4 w-4" strokeWidth={1.5} />Run Analysis</>
          }
        </Button>
      </CardContent>
    </Card>
  )
}

// ============================================================================
// Main page
// ============================================================================

const containerVariants = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: { staggerChildren: 0.07 } },
}
const itemVariants = { hidden: { opacity: 0, y: 20 }, visible: { opacity: 1, y: 0 } }

export default function AIInsightsPage() {
  const [data, setData] = useState<InsightsResponse | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isAnalyzing, setIsAnalyzing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [activeFilter, setActiveFilter] = useState('all')
  const [activeTab, setActiveTab] = useState<'summary' | 'patterns' | 'actions'>('summary')

  const fetchInsights = useCallback(async (filter = activeFilter) => {
    setIsLoading(true)
    setError(null)
    try {
      const params = new URLSearchParams()
      if (filter !== 'all') {
        // Severity filters
        if (['critical', 'warning', 'info'].includes(filter)) {
          params.set('severity', filter)
        } else {
          // Category filters
          params.set('category', filter)
        }
      }
      const qs = params.toString()
      const result = await apiClient.get<InsightsResponse>(
        `/api/ai/insights${qs ? `?${qs}` : ''}`
      )
      setData(result)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load insights')
    } finally {
      setIsLoading(false)
    }
  }, [activeFilter])

  useEffect(() => { fetchInsights() }, [fetchInsights])

  const handleAnalyze = async () => {
    setIsAnalyzing(true)
    setError(null)
    try {
      await apiClient.post('/api/ai/insights/analyze')
      await fetchInsights('all')
      setActiveFilter('all')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Analysis failed')
    } finally {
      setIsAnalyzing(false)
    }
  }

  const handleFilterChange = (f: string) => {
    setActiveFilter(f)
    fetchInsights(f)
  }

  const insights = data?.insights ?? []
  const run = data?.latest_run

  // Derived stats
  const criticalCount = data?.critical_count ?? 0
  const warningCount = data?.warning_count ?? 0
  const infoCount = data?.info_count ?? 0

  // Tab-based grouping
  const patternInsights = insights.filter(i => ['buying_group', 'high_intent'].includes(i.insight_category))
  const actionInsights  = insights.filter(i => ['rep_capacity', 'duplicate_lead', 'consent_anomaly'].includes(i.insight_category))

  return (
    <motion.div className="space-y-6" variants={containerVariants} initial="hidden" animate="visible">

      {/* ── Header ─────────────────────────────────────────────────── */}
      <motion.div variants={itemVariants} className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div>
          <h1 className="text-display-3 font-bold tracking-tight text-brand-navy lg:text-display-2">
            AI Insights
          </h1>
          <p className="mt-1 text-lg text-muted-foreground">
            Sales intelligence derived from real operational data.
          </p>
          {run && (
            <p className="mt-1 text-xs text-muted-foreground">
              Last analyzed: {fmtTs(run.started_at)}
              {run.policy_evaluations_scanned != null && (
                <> · {run.policy_evaluations_scanned} evaluations scanned</>
              )}
              {run.insights_generated != null && (
                <> · {run.insights_generated} insight{run.insights_generated !== 1 ? 's' : ''} generated</>
              )}
            </p>
          )}
        </div>
        <Button variant="gradient" onClick={handleAnalyze} disabled={isAnalyzing} className="flex-shrink-0">
          {isAnalyzing
            ? <><Icons.loader className="mr-2 h-4 w-4 animate-spin" />Analyzing…</>
            : <><Icons.sparkles className="mr-2 h-4 w-4" strokeWidth={1.5} />Run Analysis</>
          }
        </Button>
      </motion.div>

      {/* ── Error ─────────────────────────────────────────────────── */}
      {error && (
        <motion.div variants={itemVariants} className="rounded-lg border border-red-200 bg-red-50 p-4">
          <div className="flex items-center gap-2 text-red-700">
            <Icons.alertCircle className="h-4 w-4 flex-shrink-0" />
            <p className="text-sm font-medium">{error}</p>
          </div>
        </motion.div>
      )}

      {/* ── Stats ─────────────────────────────────────────────────── */}
      <motion.div variants={itemVariants} className="grid gap-4 sm:grid-cols-3">
        {[
          { count: criticalCount, label: 'Critical Issues',   bg: 'bg-red-100',   icon: Icons.alertCircle,  color: 'text-red-600' },
          { count: warningCount,  label: 'Warnings',          bg: 'bg-amber-100', icon: Icons.alertTriangle,color: 'text-amber-600' },
          { count: infoCount,     label: 'Recommendations',   bg: 'bg-blue-100',  icon: Icons.lightbulb,    color: 'text-blue-600' },
        ].map(s => (
          <Card key={s.label} className="relative overflow-hidden">
            <CardWatermark opacity={2} scale={0.8} />
            <CardContent className="relative z-10 flex items-center gap-4 py-5">
              <div className={cn('flex h-11 w-11 items-center justify-center rounded-xl', s.bg)}>
                <s.icon className={cn('h-5 w-5', s.color)} strokeWidth={1.5} />
              </div>
              <div>
                <p className="text-2xl font-bold text-brand-navy">{isLoading ? '—' : s.count}</p>
                <p className="text-sm text-muted-foreground">{s.label}</p>
              </div>
            </CardContent>
          </Card>
        ))}
      </motion.div>

      {/* ── Filter bar ────────────────────────────────────────────── */}
      <motion.div variants={itemVariants} className="flex flex-wrap gap-2">
        {FILTER_OPTIONS.map(f => (
          <button
            key={f.id}
            onClick={() => handleFilterChange(f.id)}
            className={cn(
              'px-3 py-1.5 rounded-full text-xs font-medium transition-colors',
              activeFilter === f.id
                ? 'bg-brand-navy text-white'
                : 'bg-gray-100 text-muted-foreground hover:bg-gray-200'
            )}
          >
            {f.label}
          </button>
        ))}
      </motion.div>

      {/* ── Tab bar ───────────────────────────────────────────────── */}
      <motion.div variants={itemVariants}>
        <div className="inline-flex items-center gap-1 rounded-xl bg-white/50 border border-border/50 p-1 backdrop-blur-sm">
          {([
            { id: 'summary',  label: 'Summary',  Icon: Icons.activity },
            { id: 'patterns', label: 'Patterns', Icon: Icons.layers },
            { id: 'actions',  label: 'Actions',  Icon: Icons.zap },
          ] as const).map(tab => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                'relative flex items-center gap-2 rounded-lg px-4 py-2.5 text-sm font-medium transition-all',
                activeTab === tab.id ? 'text-white' : 'text-muted-foreground hover:text-foreground hover:bg-white/50'
              )}
            >
              {activeTab === tab.id && (
                <motion.div
                  layoutId="activeInsightTab"
                  className="absolute inset-0 rounded-lg bg-brand-navy shadow-sm"
                  transition={{ type: 'spring', stiffness: 400, damping: 30 }}
                />
              )}
              <span className="relative z-10 flex items-center gap-2">
                <tab.Icon className="h-4 w-4" strokeWidth={1.5} />
                <span className="hidden sm:inline">{tab.label}</span>
              </span>
            </button>
          ))}
        </div>
      </motion.div>

      {/* ── Tab content ───────────────────────────────────────────── */}
      <AnimatePresence mode="wait">
        <motion.div
          key={activeTab + activeFilter}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -10 }}
          transition={{ duration: 0.18 }}
        >
          {isLoading ? (
            <div className="flex items-center justify-center py-16">
              <Icons.loader className="h-8 w-8 animate-spin text-brand-cornflower" />
              <span className="ml-3 text-muted-foreground">Loading insights…</span>
            </div>
          ) : insights.length === 0 && !run ? (
            <EmptyState onAnalyze={handleAnalyze} isAnalyzing={isAnalyzing} />
          ) : (
            <>
              {/* Summary tab */}
              {activeTab === 'summary' && (
                <Card className="relative overflow-hidden">
                  <CardWatermark opacity={2} />
                  <CardHeader className="relative z-10">
                    <CardTitle>All Insights</CardTitle>
                    <CardDescription>
                      {insights.length === 0
                        ? 'No insights match the current filter. Try "All" or run a fresh analysis.'
                        : `${insights.length} insight${insights.length !== 1 ? 's' : ''} from real operational data.`
                      }
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="relative z-10 space-y-3">
                    {insights.length === 0 ? (
                      <div className="flex flex-col items-center py-10 text-center gap-3">
                        <Icons.activity className="h-8 w-8 text-muted-foreground" strokeWidth={1.5} />
                        <p className="text-sm text-muted-foreground">
                          {run
                            ? 'No insights in this category yet. Run analysis after more workflows complete.'
                            : 'Run analysis to generate real insights.'
                          }
                        </p>
                        <Button variant="outline" size="sm" onClick={handleAnalyze} disabled={isAnalyzing}>
                          <Icons.refresh className="mr-1.5 h-3.5 w-3.5" />
                          {isAnalyzing ? 'Analyzing…' : 'Run Analysis'}
                        </Button>
                      </div>
                    ) : (
                      insights.map(insight => (
                        <InsightCard key={insight.id} insight={insight} />
                      ))
                    )}
                  </CardContent>
                </Card>
              )}

              {/* Patterns tab — buying group + high intent */}
              {activeTab === 'patterns' && (
                <Card className="relative overflow-hidden">
                  <CardWatermark opacity={2} />
                  <CardHeader className="relative z-10">
                    <CardTitle>Intent & Buying-Group Patterns</CardTitle>
                    <CardDescription>
                      Account-level signals derived from lead evaluation activity.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="relative z-10 space-y-3">
                    {patternInsights.length === 0 ? (
                      <div className="flex flex-col items-center py-10 text-center gap-2">
                        <Icons.trendingUp className="h-8 w-8 text-muted-foreground" strokeWidth={1.5} />
                        <p className="text-sm text-muted-foreground">
                          No buying-group or high-intent patterns detected yet.
                          Trigger more workflow runs to build evidence.
                        </p>
                      </div>
                    ) : (
                      patternInsights.map(insight => (
                        <InsightCard key={insight.id} insight={insight} />
                      ))
                    )}
                  </CardContent>
                </Card>
              )}

              {/* Actions tab — capacity, duplicates, consent */}
              {activeTab === 'actions' && (
                <Card className="relative overflow-hidden">
                  <CardWatermark opacity={2} />
                  <CardHeader className="relative z-10">
                    <CardTitle>Required Actions</CardTitle>
                    <CardDescription>
                      Routing risk, duplicate leads, and consent issues that need attention.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="relative z-10 space-y-3">
                    {actionInsights.length === 0 ? (
                      <div className="flex flex-col items-center py-10 text-center gap-2">
                        <Icons.check className="h-8 w-8 text-emerald-500" strokeWidth={1.5} />
                        <p className="text-sm text-muted-foreground">
                          No urgent actions required at this time.
                        </p>
                      </div>
                    ) : (
                      actionInsights.map(insight => (
                        <InsightCard key={insight.id} insight={insight} />
                      ))
                    )}
                  </CardContent>
                </Card>
              )}
            </>
          )}
        </motion.div>
      </AnimatePresence>

      {/* ── Data source note ──────────────────────────────────────── */}
      <motion.div variants={itemVariants}>
        <div className="rounded-lg border border-gray-200 bg-gray-50 px-4 py-3">
          <p className="text-xs text-muted-foreground">
            <span className="font-semibold text-gray-700">Data sources: </span>
            <code className="bg-white border rounded px-1">policy_evaluations</code> ·{' '}
            <code className="bg-white border rounded px-1">audit_logs</code> ·{' '}
            <code className="bg-white border rounded px-1">ai_policies</code>
            {run && run.policy_evaluations_scanned != null && (
              <> · {run.policy_evaluations_scanned} evaluations in last 30 days</>
            )}
            {' · '}No demo data — all insights reflect real agent activity.
          </p>
        </div>
      </motion.div>

    </motion.div>
  )
}
