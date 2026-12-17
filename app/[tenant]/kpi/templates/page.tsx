'use client'

import { Skeleton } from '@/components/ui/skeleton'
import { Button } from '@/components/ui/button'

import { useState, useEffect, useCallback } from 'react'
import { useSearchParams } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { KPITemplateEditor } from '@/components/kpi/KPITemplateEditor'
import { TargetEditor } from '@/components/kpi/TargetEditor'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { toast } from 'sonner'
import type { KpiFormTemplate } from '@/lib/types/database'
import { useTenantId } from '@/lib/tenant-context'

export default function KPITemplatesPage() {
  const searchParams = useSearchParams()
  const requestedTab = searchParams.get('tab')
  const initialTab = requestedTab === 'objetivos' || requestedTab === 'closer' ? requestedTab : 'setter'
  const tenantId = useTenantId()
  const [setterTemplates, setSetterTemplates] = useState<KpiFormTemplate[]>([])
  const [closerTemplates, setCloserTemplates] = useState<KpiFormTemplate[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)

  const fetchTemplates = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    const supabase = createClient()
    const { data, error } = await supabase
      .from('kpi_form_templates')
      .select('*')
      .eq('tenant_id', tenantId)
      .order('sort_order')

    if (error) {
      // Sin este `setLoading(false)` la pantalla se quedaba en el esqueleto para siempre.
      setLoadError(error.message || 'No se pudieron leer las plantillas')
      toast.error('Error al cargar plantillas', { description: error.message })
      setLoading(false)
      return
    }

    const all = data ?? []
    setSetterTemplates(all.filter((t) => t.role_key === 'setter'))
    setCloserTemplates(all.filter((t) => t.role_key === 'closer'))
    setLoading(false)
  }, [tenantId])

  useEffect(() => {
    fetchTemplates()
  }, [fetchTemplates])

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-foreground">Formularios KPI</h1>
        <p className="text-muted-foreground text-sm mt-1">Configura los campos de informe diario por rol</p>
      </div>

      {loading ? (
        <Skeleton className="h-64" />
      ) : loadError ? (
        <div role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 p-4">
          <p className="text-sm text-red-300">No se pudieron cargar las plantillas: {loadError}</p>
          <Button variant="outline" size="sm" className="mt-3" onClick={() => void fetchTemplates()}>
            Reintentar
          </Button>
        </div>
      ) : (
        <Tabs defaultValue={initialTab}>
          <TabsList className="bg-card border border-border">
            <TabsTrigger value="setter">Setter</TabsTrigger>
            <TabsTrigger value="closer">Closer</TabsTrigger>
            <TabsTrigger value="objetivos">Objetivos del dashboard</TabsTrigger>
          </TabsList>

          <TabsContent value="setter" className="mt-4">
            <div className="dashboard-card p-6">
              <h3 className="text-sm font-medium text-muted-foreground mb-4">Campos para Setters</h3>
              <KPITemplateEditor roleKey="setter" templates={setterTemplates} onUpdate={fetchTemplates} />
            </div>
          </TabsContent>

          <TabsContent value="closer" className="mt-4">
            <div className="dashboard-card p-6">
              <h3 className="text-sm font-medium text-muted-foreground mb-4">Campos para Closers</h3>
              <KPITemplateEditor roleKey="closer" templates={closerTemplates} onUpdate={fetchTemplates} />
            </div>
          </TabsContent>

          <TabsContent value="objetivos" className="mt-4">
            <div className="dashboard-card p-6">
              <TargetEditor />
            </div>
          </TabsContent>
        </Tabs>
      )}
    </div>
  )
}
