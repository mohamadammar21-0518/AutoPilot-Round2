'use client'

/**
 * AIPolicyEditModal
 *
 * Dedicated editor for the 3 built-in business-rule policies returned by
 * GET /api/ai/policies.  Each policy_type renders its own config fields so
 * judges can change ICP threshold, consent requirement, SDR capacity, etc.
 * directly from the Command Center without touching code.
 *
 * Saves via PATCH /api/ai/policies/{id}
 */

import { useEffect, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Icons } from '@/components/ui/icons'
import { apiClient } from '@/lib/api-client'

// ============================================================================
// Types
// ============================================================================

export interface AIPolicy {
  id: number
  name: string
  description: string | null
  policy_type: string
  configuration: Record<string, unknown>
  enabled: boolean
  execution_count: number
  last_executed_at: string | null
  created_at: string
  updated_at: string
}

interface Props {
  policy: AIPolicy | null
  isOpen: boolean
  onClose: () => void
  onSaved: (updated: AIPolicy) => void
}

// ============================================================================
// Config field components
// ============================================================================

function FieldRow({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <label className="block text-sm font-medium text-foreground">{label}</label>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      {children}
    </div>
  )
}

function Toggle({
  value,
  onChange,
  labelOn = 'Yes',
  labelOff = 'No',
}: {
  value: boolean
  onChange: (v: boolean) => void
  labelOn?: string
  labelOff?: string
}) {
  return (
    <button
      type="button"
      onClick={() => onChange(!value)}
      className={cn(
        'relative inline-flex h-7 w-14 items-center rounded-full transition-colors',
        value ? 'bg-emerald-500' : 'bg-gray-300'
      )}
    >
      <span
        className={cn(
          'inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform',
          value ? 'translate-x-8' : 'translate-x-1'
        )}
      />
      <span className="sr-only">{value ? labelOn : labelOff}</span>
    </button>
  )
}

// ─── Consent & Outreach ───────────────────────────────────────────────────────

function ConsentConfig({
  cfg,
  onChange,
}: {
  cfg: Record<string, unknown>
  onChange: (next: Record<string, unknown>) => void
}) {
  const requireConsent = cfg.require_valid_consent !== false
  const statuses: string[] = Array.isArray(cfg.allowed_consent_statuses)
    ? (cfg.allowed_consent_statuses as string[])
    : []
  const [tagInput, setTagInput] = useState('')

  const addStatus = () => {
    const s = tagInput.trim().toLowerCase()
    if (s && !statuses.includes(s)) {
      onChange({ ...cfg, allowed_consent_statuses: [...statuses, s] })
    }
    setTagInput('')
  }

  const removeStatus = (s: string) => {
    onChange({ ...cfg, allowed_consent_statuses: statuses.filter((x) => x !== s) })
  }

  return (
    <div className="space-y-5">
      <FieldRow
        label="Require valid consent"
        hint="When enabled, leads without a recognised consent status are blocked and escalated to Workbench."
      >
        <div className="flex items-center gap-3 mt-1">
          <Toggle
            value={requireConsent}
            onChange={(v) => onChange({ ...cfg, require_valid_consent: v })}
          />
          <span className={cn('text-sm font-semibold', requireConsent ? 'text-emerald-600' : 'text-gray-500')}>
            {requireConsent ? 'Enabled' : 'Disabled'}
          </span>
        </div>
      </FieldRow>

      <FieldRow
        label="Allowed consent statuses"
        hint='Comma-separated values treated as valid consent. e.g. "opted_in", "confirmed"'
      >
        <div className="flex flex-wrap gap-2 mb-2">
          {statuses.map((s) => (
            <span
              key={s}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium bg-emerald-100 text-emerald-700"
            >
              {s}
              <button
                type="button"
                onClick={() => removeStatus(s)}
                className="text-emerald-500 hover:text-emerald-700"
              >
                <Icons.close className="h-3 w-3" />
              </button>
            </span>
          ))}
          {statuses.length === 0 && (
            <span className="text-xs text-muted-foreground italic">No statuses configured</span>
          )}
        </div>
        <div className="flex gap-2">
          <input
            type="text"
            value={tagInput}
            onChange={(e) => setTagInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), addStatus())}
            placeholder="e.g. opted_in"
            className="flex-1 px-3 py-2 text-sm rounded-lg border border-input focus:outline-none focus:ring-2 focus:ring-brand-cornflower/50"
          />
          <Button type="button" variant="outline" size="sm" onClick={addStatus}>
            Add
          </Button>
        </div>
      </FieldRow>
    </div>
  )
}

// ─── ICP Outreach Threshold ───────────────────────────────────────────────────

function ICPConfig({
  cfg,
  onChange,
}: {
  cfg: Record<string, unknown>
  onChange: (next: Record<string, unknown>) => void
}) {
  const score = Number(cfg.minimum_score ?? 7)

  return (
    <div className="space-y-5">
      <FieldRow
        label="Minimum intent / ICP score"
        hint="Leads with a score below this threshold are blocked from outreach. Change this value and the same lead score can flip from BLOCKED → ALLOWED."
      >
        <div className="flex items-center gap-4 mt-1">
          <input
            type="range"
            min={1}
            max={10}
            step={1}
            value={score}
            onChange={(e) => onChange({ ...cfg, minimum_score: Number(e.target.value) })}
            className="flex-1 accent-brand-cornflower"
          />
          <span className="w-14 text-center text-2xl font-bold text-brand-navy tabular-nums">
            {score}
            <span className="text-sm font-normal text-muted-foreground"> /10</span>
          </span>
        </div>
        <div className="flex justify-between text-[10px] text-muted-foreground px-0.5 mt-0.5">
          <span>1 — Any lead</span>
          <span>10 — Only perfect leads</span>
        </div>
      </FieldRow>

      <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-sm text-amber-800">
        <strong>Demo tip:</strong> Set to <code className="font-mono">6</code>, then trigger a
        workflow with intent_score&nbsp;=&nbsp;6 — it will be <span className="font-semibold text-emerald-700">ALLOWED</span>.
        Set back to <code className="font-mono">7</code> — the same run is&nbsp;
        <span className="font-semibold text-red-600">BLOCKED</span>.
      </div>
    </div>
  )
}

// ─── Territory & SDR Capacity ─────────────────────────────────────────────────

function TerritoryConfig({
  cfg,
  onChange,
}: {
  cfg: Record<string, unknown>
  onChange: (next: Record<string, unknown>) => void
}) {
  const maxLeads = Number(cfg.maximum_active_leads_per_rep ?? 20)
  const respectTerritory = cfg.respect_territory !== false

  return (
    <div className="space-y-5">
      <FieldRow
        label="Maximum active leads per rep"
        hint="When an SDR's active lead count reaches this number they are considered at capacity. The lead is rerouted or sent to Workbench."
      >
        <div className="flex items-center gap-4 mt-1">
          <input
            type="range"
            min={1}
            max={100}
            step={1}
            value={maxLeads}
            onChange={(e) => onChange({ ...cfg, maximum_active_leads_per_rep: Number(e.target.value) })}
            className="flex-1 accent-brand-cornflower"
          />
          <input
            type="number"
            min={1}
            max={100}
            value={maxLeads}
            onChange={(e) => onChange({ ...cfg, maximum_active_leads_per_rep: Number(e.target.value) })}
            className="w-20 text-center text-lg font-bold text-brand-navy border border-input rounded-lg px-2 py-1 focus:outline-none focus:ring-2 focus:ring-brand-cornflower/50"
          />
        </div>
      </FieldRow>

      <FieldRow
        label="Respect territory boundaries"
        hint="When enabled, leads are only assigned to SDRs whose territory matches the lead's territory."
      >
        <div className="flex items-center gap-3 mt-1">
          <Toggle
            value={respectTerritory}
            onChange={(v) => onChange({ ...cfg, respect_territory: v })}
          />
          <span className={cn('text-sm font-semibold', respectTerritory ? 'text-emerald-600' : 'text-gray-500')}>
            {respectTerritory ? 'Enforced' : 'Ignored'}
          </span>
        </div>
      </FieldRow>
    </div>
  )
}

// ============================================================================
// Main modal
// ============================================================================

const overlayVariants = { hidden: { opacity: 0 }, visible: { opacity: 1 }, exit: { opacity: 0 } }
const modalVariants = {
  hidden: { opacity: 0, scale: 0.95, y: 16 },
  visible: { opacity: 1, scale: 1, y: 0 },
  exit: { opacity: 0, scale: 0.95, y: 16 },
}

const POLICY_TYPE_LABELS: Record<string, string> = {
  consent_outreach: 'Consent & Outreach',
  icp_threshold: 'ICP Outreach Threshold',
  territory_capacity: 'Territory & SDR Capacity',
}

export function AIPolicyEditModal({ policy, isOpen, onClose, onSaved }: Props) {
  const [cfg, setCfg] = useState<Record<string, unknown>>({})
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (policy) setCfg({ ...(policy.configuration ?? {}) })
  }, [policy])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    if (isOpen) {
      window.addEventListener('keydown', onKey)
      document.body.style.overflow = 'hidden'
    }
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = ''
    }
  }, [isOpen, onClose])

  const handleSave = async () => {
    if (!policy) return
    setIsSaving(true)
    setError(null)
    try {
      const updated = await apiClient.patch<AIPolicy>(`/api/ai/policies/${policy.id}`, {
        configuration: cfg,
      })
      onSaved(updated)
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save. Please try again.')
    } finally {
      setIsSaving(false)
    }
  }

  if (!isOpen || !policy) return null

  const typeLabel = POLICY_TYPE_LABELS[policy.policy_type] ?? policy.policy_type

  return (
    <AnimatePresence>
      <motion.div
        className="fixed inset-0 z-[500] flex items-center justify-center p-4"
        style={{ backgroundColor: 'rgba(26,35,64,0.55)', backdropFilter: 'blur(8px)' }}
        variants={overlayVariants}
        initial="hidden"
        animate="visible"
        exit="exit"
        onClick={onClose}
      >
        <motion.div
          className="relative w-full max-w-lg bg-white rounded-2xl shadow-2xl overflow-hidden flex flex-col"
          variants={modalVariants}
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-brand-cornflower/10">
                <Icons.settings className="h-5 w-5 text-brand-cornflower" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-brand-navy">{policy.name}</h2>
                <p className="text-xs text-muted-foreground">{typeLabel} · Edit Configuration</p>
              </div>
            </div>
            <Button variant="ghost" size="icon" onClick={onClose}>
              <Icons.close className="h-5 w-5" />
            </Button>
          </div>

          {/* Body */}
          <div className="flex-1 overflow-y-auto px-6 py-5">
            {policy.policy_type === 'consent_outreach' && (
              <ConsentConfig cfg={cfg} onChange={setCfg} />
            )}
            {policy.policy_type === 'icp_threshold' && (
              <ICPConfig cfg={cfg} onChange={setCfg} />
            )}
            {policy.policy_type === 'territory_capacity' && (
              <TerritoryConfig cfg={cfg} onChange={setCfg} />
            )}
            {!['consent_outreach', 'icp_threshold', 'territory_capacity'].includes(policy.policy_type) && (
              <div className="space-y-2">
                <p className="text-sm text-muted-foreground">
                  Raw JSON configuration for policy type <code className="font-mono">{policy.policy_type}</code>:
                </p>
                <textarea
                  rows={8}
                  value={JSON.stringify(cfg, null, 2)}
                  onChange={(e) => {
                    try { setCfg(JSON.parse(e.target.value)) } catch { /* let user keep typing */ }
                  }}
                  className="w-full font-mono text-xs px-3 py-2 rounded-lg border border-input focus:outline-none focus:ring-2 focus:ring-brand-cornflower/50 resize-none"
                />
              </div>
            )}

            {error && (
              <div className="mt-4 p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">
                {error}
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-gray-200 bg-gray-50">
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button variant="gradient" onClick={handleSave} disabled={isSaving}>
              {isSaving ? (
                <>
                  <Icons.loader className="h-4 w-4 mr-2 animate-spin" />
                  Saving…
                </>
              ) : (
                <>
                  <Icons.check className="h-4 w-4 mr-2" />
                  Save Changes
                </>
              )}
            </Button>
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  )
}
