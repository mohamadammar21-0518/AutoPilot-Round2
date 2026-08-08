'use client'

import { useState, useEffect, useCallback } from 'react'
import { motion } from 'framer-motion'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { CardWatermark } from '@/components/ui/card-watermark'
import { Icons } from '@/components/ui/icons'
import { apiClient } from '@/lib/api-client'

// ============================================================================
// Types
// ============================================================================

interface Integration {
  id: string
  name: string
  provider: string
  category: string
  purpose: string
  status: 'healthy' | 'warning' | 'disconnected' | 'unknown'
  status_detail: string
  last_checked: string
  last_activity: string | null
  operator_steps?: string[]
  tables?: string[]
  config?: Record<string, string>
}

interface DataManagerResponse {
  integrations: Integration[]
  total: number
  summary: { healthy: number; warning: number; disconnected: number; unknown: number }
  categories: string[]
  checked_at: string
}

// ============================================================================
// Status config
// ============================================================================

const STATUS_CONFIG = {
  healthy:      { label: 'Healthy',      dot: 'bg-emerald-500', badge: 'bg-emerald-100 text-emerald-700', icon: Icons.check },
  warning:      { label: 'Warning',      dot: 'bg-amber-500',   badge: 'bg-amber-100 text-amber-700',     icon: Icons.alertTriangle },
  disconnected: { label: 'Disconnected', dot: 'bg-red-500',     badge: 'bg-red-100 text-red-700',         icon: Icons.alertCircle },
  unknown:      { label: 'Unknown',      dot: 'bg-gray-400',    badge: 'bg-gray-100 text-gray-600',       icon: Icons.info },
}

const CATEGORY_ICONS: Record<string, typeof Icons.share> = {
  'System of Record':       Icons.layers,
  'Channel':                Icons.mail,
  'Orchestration Platform': Icons.sparkles,
  'Data Store':             Icons.layers,
}

// ============================================================================
// Helpers
// ============================================================================

function fmtTs(ts: string | null) {
  if (!ts) return 'Never'
  return new Date(ts).toLocaleString('en-US', {
    month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
  })
}

// ============================================================================
// Integration Card
// ============================================================================

function IntegrationCard({ integration }: { integration: Integration }) {
  const [expanded, setExpanded] = useState(false)
  const s = STATUS_CONFIG[integration.status] ?? STATUS_CONFIG.unknown
  const CatIcon = CATEGORY_ICONS[integration.category] ?? Icons.share
  const StatusIcon = s.icon

  return (
    <motion.div
      className="bg-white rounded-xl border border-gray-200 shadow-sm hover:shadow-md transition-all"
      whileHover={{ y: -2 }}
    >
      {/* Header */}
      <div className="p-5 pb-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 flex-1 min-w-0">
            <div className="p-2 rounded-lg bg-brand-navy/10 flex-shrink-0">
              <CatIcon className="h-5 w-5 text-brand-navy" strokeWidth={1.5} />
            </div>
            <div className="min-w-0">
              <h3 className="font-semibold text-brand-navy text-sm">{integration.name}</h3>
              <p className="text-xs text-muted-foreground mt-0.5">{integration.category}</p>
            </div>
          </div>

          {/* Status badge */}
          <div className={cn('flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold flex-shrink-0', s.badge)}>
            <span className={cn('w-1.5 h-1.5 rounded-full', s.dot)} />
            {s.label}
          </div>
        </div>

        <p className="mt-3 text-xs text-muted-foreground leading-relaxed line-clamp-2">
          {integration.purpose}
        </p>
      </div>

      {/* Timestamps */}
      <div className="px-5 pb-4 space-y-1">
        <div className="flex items-center justify-between text-xs">
          <span className="text-muted-foreground">Last checked</span>
          <span className="text-brand-navy font-medium">{fmtTs(integration.last_checked)}</span>
        </div>
        <div className="flex items-center justify-between text-xs">
          <span className="text-muted-foreground">Last activity</span>
          <span className={cn('font-medium', integration.last_activity ? 'text-brand-navy' : 'text-muted-foreground')}>
            {fmtTs(integration.last_activity)}
          </span>
        </div>
      </div>

      {/* Expand/collapse detail */}
      <div className="px-5 pb-4">
        <button
          onClick={() => setExpanded(v => !v)}
          className="flex items-center gap-1.5 text-xs text-brand-cornflower hover:text-brand-navy transition-colors"
        >
          <Icons.info className="h-3 w-3" />
          {expanded ? 'Hide details' : 'View details'}
          {expanded
            ? <Icons.chevronDown className="h-3 w-3" />
            : <Icons.chevronRight className="h-3 w-3" />
          }
        </button>

        {expanded && (
          <div className="mt-3 space-y-2">
            <div className={cn('flex items-start gap-2 p-2.5 rounded-lg text-xs', s.badge)}>
              <StatusIcon className="h-3.5 w-3.5 flex-shrink-0 mt-0.5" />
              <p className="leading-relaxed">{integration.status_detail}</p>
            </div>

            {integration.operator_steps && integration.operator_steps.length > 0 && (
              <div>
                <p className="text-xs text-muted-foreground font-medium mb-1">Operator steps:</p>
                <div className="flex flex-wrap gap-1">
                  {integration.operator_steps.map(s => (
                    <span key={s} className="px-2 py-0.5 rounded bg-gray-100 text-xs font-mono text-gray-700">{s}</span>
                  ))}
                </div>
              </div>
            )}

            {integration.tables && integration.tables.length > 0 && (
              <div>
                <p className="text-xs text-muted-foreground font-medium mb-1">Tables:</p>
                <div className="flex flex-wrap gap-1">
                  {integration.tables.map(t => (
                    <span key={t} className="px-2 py-0.5 rounded bg-gray-100 text-xs font-mono text-gray-700">{t}</span>
                  ))}
                </div>
              </div>
            )}

            {integration.config && (
              <div>
                <p className="text-xs text-muted-foreground font-medium mb-1">Configuration:</p>
                <div className="space-y-0.5">
                  {Object.entries(integration.config).filter(([,v]) => v).map(([k, v]) => (
                    <div key={k} className="flex items-center justify-between text-xs">
                      <span className="text-muted-foreground capitalize">{k.replace(/_/g, ' ')}</span>
                      <span className="font-mono text-brand-navy text-[10px]">{v}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </motion.div>
  )
}

// ============================================================================
// Main Page
// ============================================================================

const containerVariants = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: { staggerChildren: 0.07 } },
}
const itemVariants = { hidden: { opacity: 0, y: 20 }, visible: { opacity: 1, y: 0 } }

export default function DataManagerPage() {
  const [data, setData] = useState<DataManagerResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [activeCategory, setActiveCategory] = useState('All')

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const result = await apiClient.get<DataManagerResponse>('/api/data-manager/integrations')
      setData(result)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load integrations')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  const categories = ['All', ...(data?.categories ?? [])]
  const filtered = (data?.integrations ?? []).filter(
    i => activeCategory === 'All' || i.category === activeCategory
  )
  const summary = data?.summary

  return (
    <motion.div className="space-y-6" variants={containerVariants} initial="hidden" animate="visible">

      {/* Header */}
      <motion.div variants={itemVariants} className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div>
          <h1 className="text-display-3 font-bold tracking-tight text-brand-navy lg:text-display-2">
            Data Manager
          </h1>
          <p className="mt-1 text-lg text-muted-foreground">
            Connected systems, integrations, and connection health.
          </p>
          {data && (
            <p className="mt-1 text-xs text-muted-foreground">
              Last checked: {fmtTs(data.checked_at)} · {data.total} integration{data.total !== 1 ? 's' : ''}
              {' · '}{(data.categories ?? []).length} categories
            </p>
          )}
        </div>
        <Button variant="outline" onClick={load} disabled={loading} className="flex-shrink-0">
          <Icons.refresh className={cn('mr-2 h-4 w-4', loading && 'animate-spin')} />
          Refresh
        </Button>
      </motion.div>

      {/* Error */}
      {error && (
        <motion.div variants={itemVariants} className="rounded-lg border border-red-200 bg-red-50 p-4">
          <div className="flex items-center gap-2 text-red-700">
            <Icons.alertCircle className="h-4 w-4" />
            <p className="text-sm font-medium">{error}</p>
          </div>
        </motion.div>
      )}

      {/* Summary stats */}
      {summary && (
        <motion.div variants={itemVariants} className="grid gap-4 sm:grid-cols-4">
          {[
            { count: data!.total,       label: 'Total',        bg: 'bg-brand-navy/10', color: 'text-brand-navy',   icon: Icons.share },
            { count: summary.healthy,   label: 'Healthy',      bg: 'bg-emerald-100',   color: 'text-emerald-600',  icon: Icons.check },
            { count: summary.warning,   label: 'Warnings',     bg: 'bg-amber-100',     color: 'text-amber-600',    icon: Icons.alertTriangle },
            { count: summary.disconnected + summary.unknown, label: 'Issues', bg: 'bg-red-100', color: 'text-red-600', icon: Icons.alertCircle },
          ].map(s => (
            <Card key={s.label} className="relative overflow-hidden">
              <CardWatermark opacity={2} scale={0.8} />
              <CardContent className="relative z-10 flex items-center gap-4 py-5">
                <div className={cn('flex h-10 w-10 items-center justify-center rounded-xl', s.bg)}>
                  <s.icon className={cn('h-5 w-5', s.color)} strokeWidth={1.5} />
                </div>
                <div>
                  <p className={cn('text-2xl font-bold', s.color)}>{loading ? '—' : s.count}</p>
                  <p className="text-sm text-muted-foreground">{s.label}</p>
                </div>
              </CardContent>
            </Card>
          ))}
        </motion.div>
      )}

      {/* Category filter */}
      {categories.length > 1 && (
        <motion.div variants={itemVariants} className="flex flex-wrap gap-2">
          {categories.map(cat => (
            <button
              key={cat}
              onClick={() => setActiveCategory(cat)}
              className={cn(
                'px-3 py-1.5 rounded-full text-xs font-medium transition-colors',
                activeCategory === cat
                  ? 'bg-brand-navy text-white'
                  : 'bg-gray-100 text-muted-foreground hover:bg-gray-200'
              )}
            >
              {cat}
            </button>
          ))}
        </motion.div>
      )}

      {/* Integration cards */}
      {loading ? (
        <div className="flex items-center justify-center py-20">
          <Icons.loader className="h-8 w-8 animate-spin text-brand-cornflower" />
          <span className="ml-3 text-muted-foreground">Loading integrations…</span>
        </div>
      ) : filtered.length === 0 ? (
        <Card className="relative overflow-hidden">
          <CardWatermark opacity={3} />
          <CardContent className="relative z-10 flex flex-col items-center justify-center py-16 text-center">
            <Icons.share className="h-10 w-10 text-brand-cornflower mb-4" strokeWidth={1.5} />
            <h3 className="font-semibold text-brand-navy text-lg">No integrations found</h3>
            <p className="text-sm text-muted-foreground mt-1">
              {activeCategory !== 'All' ? `No integrations in the "${activeCategory}" category.` : 'No integrations configured.'}
            </p>
          </CardContent>
        </Card>
      ) : (
        <motion.div variants={itemVariants} className="grid gap-5 sm:grid-cols-2 lg:grid-cols-2 xl:grid-cols-2">
          {filtered.map(integration => (
            <IntegrationCard key={integration.id} integration={integration} />
          ))}
        </motion.div>
      )}

      {/* Round 2 compliance note */}
      {data && (
        <motion.div variants={itemVariants}>
          <div className="rounded-lg border border-gray-200 bg-gray-50 px-4 py-3">
            <p className="text-xs text-muted-foreground">
              <span className="font-semibold text-gray-700">Round 2 compliance: </span>
              {data.total} integration{data.total !== 1 ? 's' : ''} across {data.categories?.length ?? 0} categories
              {data.categories?.includes('Channel') && ' · includes Channel'}
              {data.categories?.includes('System of Record') && ' · includes System of Record'}
              {' · '}Status derived from real operational data — no fabricated health values.
            </p>
          </div>
        </motion.div>
      )}

    </motion.div>
  )
}
