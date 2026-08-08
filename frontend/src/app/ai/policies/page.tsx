'use client'

import { useState, useEffect, useCallback } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { CardWatermark } from '@/components/ui/card-watermark'
import { Icons } from '@/components/ui/icons'
import { PolicyCard, type Policy } from '@/components/ai/policies/PolicyCard'
import { PolicyDetailModal } from '@/components/ai/policies/PolicyDetailModal'
import { PolicyEditModal } from '@/components/ai/policies/PolicyEditModal'
import { CreateWithAI } from '@/components/ai/policies/CreateWithAI'
import { PermissionMatrixTab } from '@/components/ai/policies/PermissionMatrixTab'
import { StructuredBuilder } from '@/components/ai/policies/StructuredBuilder'
import { AIPolicyEditModal, type AIPolicy } from '@/components/ai/policies/AIPolicyEditModal'
import { apiClient } from '@/lib/api-client'

// ============================================================================
// Types — AI Policy evaluation log (from GET /api/ai/policies/evaluations)
// ============================================================================

interface PolicyEvaluation {
  id: number
  policy_id: number
  policy_name: string | null
  policy_type: string | null
  lead_id: string | null
  input_data: Record<string, unknown> | null
  threshold_used: number | null
  allowed: boolean
  result: string
  reason: string
  action: string
  evaluated_at: string
}

interface EvaluationLogResponse {
  evaluations: PolicyEvaluation[]
  total: number
  page: number
  page_size: number
  total_pages: number
}

// ============================================================================
// Animation variants
// ============================================================================

const containerVariants = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: { staggerChildren: 0.05 } },
}
const itemVariants = { hidden: { opacity: 0, y: 20 }, visible: { opacity: 1, y: 0 } }

// ============================================================================
// Tab config — added "Business Rules" and "Evaluation Log" tabs
// ============================================================================

type TabType = 'rules' | 'policies' | 'create-ai' | 'structured' | 'matrix' | 'eval-log'

const TABS = [
  { id: 'rules' as TabType,      label: 'Business Rules',   Icon: Icons.shield },
  { id: 'policies' as TabType,   label: 'All Policies',     Icon: Icons.layers },
  { id: 'create-ai' as TabType,  label: 'Create with AI',   Icon: Icons.sparkles },
  { id: 'structured' as TabType, label: 'Rule Builder',     Icon: Icons.grid },
  { id: 'eval-log' as TabType,   label: 'Evaluation Log',   Icon: Icons.activity },
  { id: 'matrix' as TabType,     label: 'Permissions',      Icon: Icons.table },
]

// ============================================================================
// Helpers
// ============================================================================

type FilterType = 'all' | 'active' | 'inactive' | 'logical' | 'natural_language'
type SortType   = 'newest' | 'oldest' | 'priority' | 'name' | 'executions'

const POLICY_TYPE_META: Record<string, { label: string; icon: React.ElementType; color: string; bg: string }> = {
  consent_outreach:   { label: 'Consent & Outreach',          icon: Icons.shield,       color: 'text-emerald-600', bg: 'bg-emerald-100' },
  icp_threshold:      { label: 'ICP Outreach Threshold',      icon: Icons.trendingUp,   color: 'text-brand-cornflower', bg: 'bg-blue-100' },
  territory_capacity: { label: 'Territory & SDR Capacity',    icon: Icons.users,        color: 'text-purple-600',  bg: 'bg-purple-100' },
}

function formatTs(ts: string) {
  return new Date(ts).toLocaleString('en-US', {
    month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
  })
}

function formatConfigValue(v: unknown): string {
  if (v === null || v === undefined) return '—'
  if (typeof v === 'boolean') return v ? 'Yes' : 'No'
  if (Array.isArray(v)) return v.length ? v.join(', ') : 'None'
  return String(v)
}

/** Convert an AIPolicy (backend int-id) into the frontend Policy shape for existing cards/modals */
function aipolicyToPolicy(p: AIPolicy): Policy {
  const cfg = p.configuration ?? {}
  const lines = Object.entries(cfg).map(([k, v]) => `${k}: ${formatConfigValue(v)}`).join(' · ')
  return {
    id: String(p.id),
    name: p.name,
    description: p.description ?? '',
    natural_language: lines || p.name,
    summary: p.description ?? lines,
    policy_type: 'natural_language',
    dsl: null,
    refined_instruction: lines,
    ai_instruction: lines,
    entity_name: p.policy_type,
    is_active: p.enabled,
    priority: 10,
    tags: [p.policy_type],
    execution_count: p.execution_count,
    last_executed_at: p.last_executed_at,
    created_at: p.created_at,
    updated_at: p.updated_at,
  }
}

// ============================================================================
// Business Rules Tab — shows the 3 real AI policies from the backend
// ============================================================================

function BusinessRulesTab() {
  const [policies, setPolicies] = useState<AIPolicy[]>([])
  const [loading, setLoading]   = useState(true)
  const [error, setError]       = useState<string | null>(null)
  const [editing, setEditing]   = useState<AIPolicy | null>(null)
  const [toggling, setToggling] = useState<number | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await apiClient.get<AIPolicy[]>('/api/ai/policies')
      // Show only the 3 built-in types first, then any others
      const builtIn = ['consent_outreach', 'icp_threshold', 'territory_capacity']
      data.sort((a, b) => {
        const ai = builtIn.indexOf(a.policy_type)
        const bi = builtIn.indexOf(b.policy_type)
        if (ai !== -1 && bi !== -1) return ai - bi
        if (ai !== -1) return -1
        if (bi !== -1) return 1
        return a.id - b.id
      })
      setPolicies(data)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load policies')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  const handleToggle = async (policy: AIPolicy) => {
    setToggling(policy.id)
    try {
      const updated = await apiClient.patch<AIPolicy>(`/api/ai/policies/${policy.id}/toggle`, {
        enabled: !policy.enabled,
      })
      setPolicies(prev => prev.map(p => p.id === updated.id ? updated : p))
    } catch { /* ignore — reload to sync */ } finally {
      setToggling(null)
    }
  }

  const handleSaved = (updated: AIPolicy) => {
    setPolicies(prev => prev.map(p => p.id === updated.id ? updated : p))
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Icons.loader className="h-8 w-8 animate-spin text-brand-cornflower" />
        <span className="ml-3 text-muted-foreground">Loading business rules…</span>
      </div>
    )
  }

  if (error) {
    return (
      <div className="flex flex-col items-center justify-center py-20 gap-4">
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm max-w-md text-center">
          <p className="font-semibold mb-1">Failed to load policies</p>
          <p>{error}</p>
          <p className="mt-2 text-xs text-red-500">Make sure the backend is running and the database migration has been applied.</p>
        </div>
        <Button variant="outline" onClick={load}>
          <Icons.refresh className="mr-2 h-4 w-4" /> Retry
        </Button>
      </div>
    )
  }

  if (policies.length === 0) {
    return (
      <Card className="relative overflow-hidden">
        <CardWatermark opacity={3} />
        <CardContent className="relative z-10 flex flex-col items-center justify-center py-16 text-center">
          <Icons.shield className="h-10 w-10 text-brand-cornflower mb-4" strokeWidth={1.5} />
          <h3 className="font-semibold text-brand-navy text-lg">No business rules yet</h3>
          <p className="text-sm text-muted-foreground mt-1 max-w-sm">
            Run the database migration to seed the 3 default policies.
          </p>
          <code className="mt-3 text-xs bg-gray-100 px-3 py-1.5 rounded-lg text-gray-700">
            docker-compose exec backend alembic upgrade head
          </code>
        </CardContent>
      </Card>
    )
  }

  return (
    <>
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {policies.map(policy => {
          const meta = POLICY_TYPE_META[policy.policy_type]
          const Icon = meta?.icon ?? Icons.settings
          const cfg = policy.configuration ?? {}
          const isToggling = toggling === policy.id

          return (
            <motion.div
              key={policy.id}
              variants={itemVariants}
              className="bg-white rounded-xl border border-gray-200 shadow-sm hover:shadow-md hover:-translate-y-0.5 transition-all"
            >
              {/* Card header */}
              <div className="p-5 pb-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <div className={cn('p-2 rounded-lg flex-shrink-0', meta?.bg ?? 'bg-gray-100')}>
                      <Icon className={cn('h-5 w-5', meta?.color ?? 'text-gray-600')} strokeWidth={1.5} />
                    </div>
                    <div>
                      <h3 className="font-semibold text-brand-navy text-sm leading-tight">{policy.name}</h3>
                      <p className="text-xs text-muted-foreground mt-0.5">{meta?.label ?? policy.policy_type}</p>
                    </div>
                  </div>
                  {/* Enable/disable toggle */}
                  <button
                    type="button"
                    onClick={() => handleToggle(policy)}
                    disabled={isToggling}
                    className={cn(
                      'relative inline-flex h-6 w-11 items-center rounded-full transition-colors flex-shrink-0',
                      isToggling ? 'opacity-50 cursor-wait' : 'cursor-pointer',
                      policy.enabled ? 'bg-emerald-500' : 'bg-gray-300'
                    )}
                    title={policy.enabled ? 'Click to disable' : 'Click to enable'}
                  >
                    <span className={cn(
                      'inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform',
                      policy.enabled ? 'translate-x-6' : 'translate-x-1'
                    )} />
                  </button>
                </div>

                {policy.description && (
                  <p className="mt-3 text-xs text-muted-foreground leading-relaxed line-clamp-2">
                    {policy.description}
                  </p>
                )}
              </div>

              {/* Config values */}
              <div className="px-5 pb-4 space-y-1.5">
                {Object.entries(cfg).map(([k, v]) => (
                  <div key={k} className="flex items-center justify-between text-xs">
                    <span className="text-muted-foreground capitalize">{k.replace(/_/g, ' ')}</span>
                    <span className={cn(
                      'font-semibold',
                      typeof v === 'boolean' ? (v ? 'text-emerald-600' : 'text-gray-500') : 'text-brand-navy'
                    )}>
                      {formatConfigValue(v)}
                    </span>
                  </div>
                ))}
              </div>

              {/* Footer */}
              <div className="px-5 py-3 border-t border-gray-100 flex items-center justify-between">
                <div className="flex items-center gap-3 text-xs text-muted-foreground">
                  <span className={cn(
                    'inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-semibold',
                    policy.enabled ? 'bg-emerald-100 text-emerald-700' : 'bg-gray-100 text-gray-500'
                  )}>
                    <span className={cn('w-1.5 h-1.5 rounded-full', policy.enabled ? 'bg-emerald-500' : 'bg-gray-400')} />
                    {policy.enabled ? 'Active' : 'Inactive'}
                  </span>
                  <span>{policy.execution_count} runs</span>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setEditing(policy)}
                >
                  <Icons.pencil className="h-3.5 w-3.5 mr-1.5" />
                  Edit
                </Button>
              </div>
            </motion.div>
          )
        })}
      </div>

      <AIPolicyEditModal
        policy={editing}
        isOpen={editing !== null}
        onClose={() => setEditing(null)}
        onSaved={handleSaved}
      />
    </>
  )
}

// ============================================================================
// Evaluation Log Tab — real records from GET /api/ai/policies/evaluations
// ============================================================================

const RESULT_STYLES: Record<string, string> = {
  ALLOWED: 'bg-emerald-100 text-emerald-700',
  BLOCKED: 'bg-red-100 text-red-700',
  REVIEW:  'bg-amber-100 text-amber-700',
}

const ACTION_LABELS: Record<string, string> = {
  PROCEED:        'Proceed',
  BLOCK_OUTREACH: 'Suppress Outreach',
  WORKBENCH:      'Escalate to Workbench',
  REASSIGN:       'Reassign SDR',
}

function EvaluationLogTab() {
  const [rows, setRows]       = useState<PolicyEvaluation[]>([])
  const [total, setTotal]     = useState(0)
  const [page, setPage]       = useState(1)
  const [loading, setLoading] = useState(true)
  const [error, setError]     = useState<string | null>(null)
  const PAGE_SIZE = 25

  const load = useCallback(async (p: number) => {
    setLoading(true)
    setError(null)
    try {
      const data = await apiClient.get<EvaluationLogResponse>(
        `/api/ai/policies/evaluations?page=${p}&page_size=${PAGE_SIZE}`
      )
      setRows(data.evaluations)
      setTotal(data.total)
      setPage(data.page)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load evaluation log')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load(1) }, [load])

  const totalPages = Math.ceil(total / PAGE_SIZE) || 1

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Icons.loader className="h-8 w-8 animate-spin text-brand-cornflower" />
        <span className="ml-3 text-muted-foreground">Loading evaluation log…</span>
      </div>
    )
  }

  if (error) {
    return (
      <div className="flex flex-col items-center justify-center py-16 gap-4">
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm max-w-md text-center">
          <p className="font-semibold mb-1">Failed to load evaluation log</p>
          <p>{error}</p>
        </div>
        <Button variant="outline" onClick={() => load(1)}>
          <Icons.refresh className="mr-2 h-4 w-4" /> Retry
        </Button>
      </div>
    )
  }

  if (rows.length === 0) {
    return (
      <Card className="relative overflow-hidden">
        <CardWatermark opacity={3} />
        <CardContent className="relative z-10 flex flex-col items-center justify-center py-16 text-center">
          <Icons.activity className="h-10 w-10 text-brand-cornflower mb-4" strokeWidth={1.5} />
          <h3 className="font-semibold text-brand-navy text-lg">No evaluations yet</h3>
          <p className="text-sm text-muted-foreground mt-1 max-w-sm">
            Evaluations are logged every time the agent endpoint is called.
            Trigger a workflow run to see results here.
          </p>
        </CardContent>
      </Card>
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">
          {total} evaluation{total !== 1 ? 's' : ''} recorded
        </p>
        <Button variant="outline" size="sm" onClick={() => load(page)}>
          <Icons.refresh className="mr-1.5 h-3.5 w-3.5" /> Refresh
        </Button>
      </div>

      {/* Log cards */}
      <div className="space-y-3">
        {rows.map(ev => {
          const inputLines = ev.input_data
            ? Object.entries(ev.input_data).map(([k, v]) => `${k}: ${v}`)
            : []
          const resultStyle = RESULT_STYLES[ev.result] ?? 'bg-gray-100 text-gray-600'
          const actionLabel = ACTION_LABELS[ev.action] ?? ev.action

          return (
            <div
              key={ev.id}
              className="bg-white rounded-xl border border-gray-200 p-4 hover:border-gray-300 transition-colors"
            >
              <div className="flex items-start justify-between gap-4 flex-wrap">
                {/* Left: timestamp + lead + policy */}
                <div className="space-y-1 flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs text-muted-foreground">{formatTs(ev.evaluated_at)}</span>
                    {ev.lead_id && (
                      <span className="px-2 py-0.5 rounded-full text-xs bg-gray-100 text-gray-700 font-mono">
                        Lead {ev.lead_id}
                      </span>
                    )}
                  </div>
                  <p className="font-semibold text-sm text-brand-navy">{ev.policy_name ?? ev.policy_type}</p>
                  {inputLines.length > 0 && (
                    <p className="text-xs text-muted-foreground">{inputLines.join(' · ')}</p>
                  )}
                  <p className="text-xs text-gray-600 mt-1 leading-relaxed">{ev.reason}</p>
                </div>

                {/* Right: result badge + action */}
                <div className="flex flex-col items-end gap-1.5 flex-shrink-0">
                  <span className={cn('px-2.5 py-1 rounded-full text-xs font-bold uppercase', resultStyle)}>
                    {ev.result}
                  </span>
                  <span className="text-xs text-muted-foreground text-right">
                    {actionLabel}
                  </span>
                  {ev.threshold_used !== null && ev.threshold_used !== undefined && (
                    <span className="text-[10px] text-muted-foreground">
                      threshold: {ev.threshold_used}
                    </span>
                  )}
                </div>
              </div>
            </div>
          )
        })}
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-3 pt-2">
          <Button
            variant="outline" size="sm"
            disabled={page <= 1}
            onClick={() => load(page - 1)}
          >
            <Icons.arrowLeft className="h-4 w-4" />
          </Button>
          <span className="text-sm text-muted-foreground">
            Page {page} of {totalPages}
          </span>
          <Button
            variant="outline" size="sm"
            disabled={page >= totalPages}
            onClick={() => load(page + 1)}
          >
            <Icons.arrowRight className="h-4 w-4" />
          </Button>
        </div>
      )}
    </div>
  )
}

// ============================================================================
// All Policies Tab — real API, replaces the demo data
// ============================================================================

function AllPoliciesTab() {
  const [policies, setPolicies] = useState<Policy[]>([])
  const [loading, setLoading]   = useState(true)
  const [error, setError]       = useState<string | null>(null)
  const [filter, setFilter]     = useState<FilterType>('all')
  const [sortBy, setSortBy]     = useState<SortType>('newest')
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedPolicy, setSelectedPolicy] = useState<Policy | null>(null)
  const [isDetailOpen, setIsDetailOpen]     = useState(false)
  const [editingPolicy, setEditingPolicy]   = useState<Policy | null>(null)
  const [isEditOpen, setIsEditOpen]         = useState(false)

  const [structuredDSL, setStructuredDSL] = useState<{conditions: Array<{field: string; operator: string; value: string}>; actions: Array<{type: string; value?: string}>; match_mode: 'all' | 'any'} | null>(null)
  const [structuredName, setStructuredName]   = useState('')
  const [isSavingStruct, setIsSavingStruct]   = useState(false)
  const [activeSubTab, setActiveSubTab]       = useState<'list' | 'create-ai' | 'structured'>('list')

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      // Fetch all AI policies and convert to the frontend Policy shape
      const aiPolicies = await apiClient.get<AIPolicy[]>('/api/ai/policies')
      setPolicies(aiPolicies.map(aipolicyToPolicy))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load policies')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  const toggleStatus = useCallback(async (id: string) => {
    const policy = policies.find(p => p.id === id)
    if (!policy) return
    try {
      await apiClient.patch(`/api/ai/policies/${id}/toggle`, { enabled: !policy.is_active })
      setPolicies(prev => prev.map(p => p.id === id ? { ...p, is_active: !p.is_active } : p))
    } catch { /* reload to sync */ load() }
  }, [policies, load])

  const deletePolicy = useCallback(async (id: string) => {
    try {
      await apiClient.delete(`/api/ai/policies/${id}`)
      setPolicies(prev => prev.filter(p => p.id !== id))
    } catch { load() }
  }, [load])

  const handlePolicyCreate = async (data: {
    name: string; description: string; naturalLanguage: string
    policyType: 'logical' | 'natural_language'; dsl: unknown
    refinedInstruction: string | null; entityName: string | null
    tags: string[]; priority: number
  }) => {
    const created = await apiClient.post<AIPolicy>('/api/ai/policies', {
      name: data.name,
      description: data.description,
      policy_type: 'custom',
      configuration: {
        natural_language: data.naturalLanguage,
        dsl: data.dsl,
        refined_instruction: data.refinedInstruction,
        entity_name: data.entityName,
        priority: data.priority,
        tags: data.tags,
      },
      enabled: true,
    })
    setPolicies(prev => [aipolicyToPolicy(created), ...prev])
    setActiveSubTab('list')
  }

  const filtered = policies
    .filter(p => {
      if (filter === 'active' && !p.is_active) return false
      if (filter === 'inactive' && p.is_active) return false
      if (searchQuery) {
        const q = searchQuery.toLowerCase()
        return p.name.toLowerCase().includes(q) || p.description.toLowerCase().includes(q)
      }
      return true
    })
    .sort((a, b) => {
      if (sortBy === 'newest') return new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      if (sortBy === 'oldest') return new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
      if (sortBy === 'name')   return a.name.localeCompare(b.name)
      if (sortBy === 'executions') return b.execution_count - a.execution_count
      return 0
    })

  const stats = {
    total: policies.length,
    active: policies.filter(p => p.is_active).length,
  }

  return (
    <div className="space-y-6">
      {/* Sub-tab bar */}
      <div className="flex gap-2">
        {(['list', 'create-ai', 'structured'] as const).map(t => (
          <button
            key={t}
            onClick={() => setActiveSubTab(t)}
            className={cn(
              'px-4 py-2 rounded-lg text-sm font-medium transition-colors',
              activeSubTab === t
                ? 'bg-brand-navy text-white'
                : 'bg-gray-100 text-muted-foreground hover:bg-gray-200'
            )}
          >
            {t === 'list' ? 'All Policies' : t === 'create-ai' ? 'Create with AI' : 'Rule Builder'}
          </button>
        ))}
      </div>

      {activeSubTab === 'create-ai' && (
        <Card className="relative overflow-hidden">
          <CardWatermark opacity={2} />
          <CardContent className="relative z-10 py-8">
            <CreateWithAI onPolicyCreate={handlePolicyCreate} onCancel={() => setActiveSubTab('list')} />
          </CardContent>
        </Card>
      )}

      {activeSubTab === 'structured' && (
        <Card className="relative overflow-hidden">
          <CardWatermark opacity={2} />
          <CardContent className="relative z-10 py-8">
            <div className="max-w-3xl mx-auto">
              <div className="text-center mb-8">
                <h2 className="text-xl font-bold text-brand-navy mb-2">Structured Rule Builder</h2>
                <p className="text-muted-foreground">Visually build rules with conditions and actions</p>
              </div>
              <div className="mb-6">
                <label className="block text-sm font-medium text-foreground mb-1.5">Rule Name *</label>
                <input type="text" value={structuredName} onChange={e => setStructuredName(e.target.value)}
                  placeholder="e.g., Auto-Approve Low Value Items"
                  className="w-full px-4 py-2.5 rounded-lg border border-gray-200 text-base focus:outline-none focus:ring-2 focus:ring-brand-cornflower/50" />
              </div>
              <StructuredBuilder onChange={dsl => setStructuredDSL(dsl)} />
              <div className="flex justify-center gap-3 mt-8">
                <Button variant="ghost" onClick={() => setActiveSubTab('list')}>Cancel</Button>
                <Button variant="gradient"
                  disabled={!structuredDSL || structuredDSL.conditions.length === 0 || !structuredName.trim() || isSavingStruct}
                  onClick={async () => {
                    if (!structuredDSL || !structuredName.trim()) return
                    setIsSavingStruct(true)
                    try {
                      await handlePolicyCreate({ name: structuredName.trim(), description: '',
                        naturalLanguage: `Structured rule: ${structuredName}`, policyType: 'logical',
                        dsl: structuredDSL, refinedInstruction: null, entityName: null, tags: ['structured'], priority: 50 })
                      setStructuredName(''); setStructuredDSL(null)
                    } finally { setIsSavingStruct(false) }
                  }}>
                  {isSavingStruct ? <><Icons.loader className="mr-2 h-4 w-4 animate-spin" />Saving…</> : <><Icons.check className="mr-2 h-4 w-4" />Save Policy</>}
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {activeSubTab === 'list' && (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            {[
              { value: stats.total,  label: 'Total',  icon: Icons.layers,  color: 'text-brand-navy',       bg: 'bg-brand-navy/10' },
              { value: stats.active, label: 'Active',  icon: Icons.check,   color: 'text-emerald-600',      bg: 'bg-emerald-100'   },
            ].map(s => (
              <div key={s.label} className="bg-white rounded-xl border border-gray-200 p-4">
                <div className="flex items-center gap-3">
                  <div className={cn('p-2 rounded-lg', s.bg)}><s.icon className={cn('h-5 w-5', s.color)} /></div>
                  <div><p className={cn('text-2xl font-bold', s.color)}>{s.value}</p><p className="text-xs text-muted-foreground">{s.label}</p></div>
                </div>
              </div>
            ))}
          </div>

          <div className="flex flex-col sm:flex-row gap-4">
            <div className="relative flex-1">
              <Icons.search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <input type="text" value={searchQuery} onChange={e => setSearchQuery(e.target.value)}
                placeholder="Search policies…"
                className="w-full pl-10 pr-4 py-2.5 rounded-lg border border-input bg-white text-sm focus:outline-none focus:ring-2 focus:ring-brand-cornflower/50" />
            </div>
            <select value={filter} onChange={e => setFilter(e.target.value as FilterType)}
              className="px-3 py-2.5 rounded-lg border border-input bg-white text-sm focus:outline-none focus:ring-2 focus:ring-brand-cornflower/50">
              <option value="all">All</option><option value="active">Active</option><option value="inactive">Inactive</option>
            </select>
            <select value={sortBy} onChange={e => setSortBy(e.target.value as SortType)}
              className="px-3 py-2.5 rounded-lg border border-input bg-white text-sm focus:outline-none focus:ring-2 focus:ring-brand-cornflower/50">
              <option value="newest">Newest</option><option value="oldest">Oldest</option>
              <option value="name">Name</option><option value="executions">Most Used</option>
            </select>
          </div>

          {loading ? (
            <div className="flex items-center justify-center py-16">
              <Icons.loader className="h-8 w-8 animate-spin text-brand-cornflower" />
            </div>
          ) : error ? (
            <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm">{error}</div>
          ) : filtered.length === 0 ? (
            <Card className="relative overflow-hidden">
              <CardWatermark opacity={3} />
              <CardContent className="relative z-10 flex flex-col items-center justify-center py-16 text-center">
                <Icons.brain className="h-8 w-8 text-brand-cornflower mb-4" strokeWidth={1.5} />
                <h3 className="font-semibold text-brand-navy">{searchQuery || filter !== 'all' ? 'No matching policies' : 'No policies yet'}</h3>
                <p className="text-sm text-muted-foreground mt-1">{searchQuery || filter !== 'all' ? 'Adjust search or filters.' : 'Create your first policy.'}</p>
                <Button variant="gradient" className="mt-6" onClick={() => setActiveSubTab('create-ai')}>
                  <Icons.sparkles className="mr-2 h-4 w-4" /> Create with AI
                </Button>
              </CardContent>
            </Card>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {filtered.map(p => (
                <PolicyCard key={p.id} policy={p} onClick={pol => { setSelectedPolicy(pol); setIsDetailOpen(true) }} />
              ))}
            </div>
          )}
        </>
      )}

      <PolicyDetailModal policy={selectedPolicy} isOpen={isDetailOpen}
        onClose={() => { setIsDetailOpen(false); setSelectedPolicy(null) }}
        onEdit={p => { setEditingPolicy(p); setIsEditOpen(true) }}
        onToggleStatus={(id) => { toggleStatus(id); setIsDetailOpen(false) }}
        onDelete={(id) => { deletePolicy(id); setIsDetailOpen(false) }} />

      <PolicyEditModal policy={editingPolicy} isOpen={isEditOpen}
        onClose={() => { setIsEditOpen(false); setEditingPolicy(null) }}
        onSave={load} />
    </div>
  )
}

// ============================================================================
// Main page component
// ============================================================================

export default function AIPoliciesPage() {
  const [activeTab, setActiveTab] = useState<TabType>('rules')

  return (
    <motion.div className="space-y-6" variants={containerVariants} initial="hidden" animate="visible">
      {/* Page header */}
      <motion.div variants={itemVariants} className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-display-3 font-bold tracking-tight text-brand-navy lg:text-display-2">
            AI Policies
          </h1>
          <p className="mt-1 text-lg text-muted-foreground">
            Editable business rules that govern how the AI Orchestrator behaves.
          </p>
        </div>
        <Button variant="gradient" onClick={() => setActiveTab('policies')}>
          <Icons.plus className="mr-2 h-4 w-4" /> Create Policy
        </Button>
      </motion.div>

      {/* Tab bar */}
      <motion.div variants={itemVariants}>
        <div className="flex gap-1 p-1.5 bg-gray-100 rounded-xl flex-wrap">
          {TABS.map(tab => (
            <motion.button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                'relative flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium transition-colors',
                activeTab === tab.id ? 'text-brand-navy' : 'text-muted-foreground hover:text-foreground'
              )}
              whileHover={{ scale: activeTab === tab.id ? 1 : 1.02 }}
              whileTap={{ scale: 0.98 }}
            >
              {activeTab === tab.id && (
                <motion.div
                  layoutId="activeTab"
                  className="absolute inset-0 bg-white rounded-lg shadow-sm"
                  transition={{ type: 'spring', stiffness: 500, damping: 35 }}
                />
              )}
              <span className="relative z-10 flex items-center gap-2">
                <tab.Icon className="h-4 w-4" />
                {tab.label}
              </span>
            </motion.button>
          ))}
        </div>
      </motion.div>

      {/* Tab content */}
      <AnimatePresence mode="popLayout">
        {activeTab === 'rules' && (
          <motion.div key="rules" initial={false} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} transition={{ duration: 0.15 }}>
            <BusinessRulesTab />
          </motion.div>
        )}

        {activeTab === 'policies' && (
          <motion.div key="policies" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} transition={{ duration: 0.15 }}>
            <AllPoliciesTab />
          </motion.div>
        )}

        {activeTab === 'create-ai' && (
          <motion.div key="create-ai" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} transition={{ duration: 0.15 }}>
            <Card className="relative overflow-hidden">
              <CardWatermark opacity={2} />
              <CardContent className="relative z-10 py-8">
                <CreateWithAI
                  onPolicyCreate={async (data) => {
                    await apiClient.post('/api/ai/policies', {
                      name: data.name, description: data.description, policy_type: 'custom',
                      configuration: { natural_language: data.naturalLanguage, dsl: data.dsl,
                        refined_instruction: data.refinedInstruction, entity_name: data.entityName,
                        priority: data.priority, tags: data.tags },
                      enabled: true,
                    })
                    setActiveTab('policies')
                  }}
                  onCancel={() => setActiveTab('rules')}
                />
              </CardContent>
            </Card>
          </motion.div>
        )}

        {activeTab === 'structured' && (
          <motion.div key="structured" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} transition={{ duration: 0.15 }}>
            <Card className="relative overflow-hidden">
              <CardWatermark opacity={2} />
              <CardContent className="relative z-10 py-8">
                <StructuredBuilder />
              </CardContent>
            </Card>
          </motion.div>
        )}

        {activeTab === 'eval-log' && (
          <motion.div key="eval-log" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} transition={{ duration: 0.15 }}>
            <EvaluationLogTab />
          </motion.div>
        )}

        {activeTab === 'matrix' && (
          <motion.div key="matrix" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} transition={{ duration: 0.15 }}>
            <PermissionMatrixTab />
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  )
}
