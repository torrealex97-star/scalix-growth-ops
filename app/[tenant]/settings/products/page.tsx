'use client'

import { Skeleton } from '@/components/ui/skeleton'

import { useCallback, useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Plus, ChevronDown, Loader2 } from 'lucide-react'
import { cn, formatCurrency, formatNumber } from '@/lib/utils'
import { toast } from 'sonner'
import type { Product, PaymentPlan } from '@/lib/types/database'
import { ProductExtrasManager } from '@/components/settings/ProductExtrasManager'
import { Estado, FilaVacia, MenuFila, Tabla, sinDecimales } from '@/components/cobros/tabla'
import { Plegado } from '@/components/marketing/graficas'
import { useTenantId } from '@/lib/tenant-context'

type ProductWithPlans = Product & { payment_plans: PaymentPlan[] }

export default function ProductsPage() {
  const tenantId = useTenantId()
  const [products, setProducts] = useState<ProductWithPlans[]>([])
  const [loading, setLoading] = useState(true)
  const [fallo, setFallo] = useState<string | null>(null)
  const [expandedProduct, setExpandedProduct] = useState<string | null>(null)
  const [productDialog, setProductDialog] = useState(false)
  const [planDialog, setPlanDialog] = useState(false)
  const [editingProduct, setEditingProduct] = useState<Product | null>(null)
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null)
  const [editingPlan, setEditingPlan] = useState<PaymentPlan | null>(null)
  const [submitting, setSubmitting] = useState(false)

  // Product form
  const [productName, setProductName] = useState('')
  const [productDesc, setProductDesc] = useState('')
  const [productDuration, setProductDuration] = useState('')

  // Plan form
  const [planName, setPlanName] = useState('')
  const [planCode, setPlanCode] = useState('')
  const [planGrossPrice, setPlanGrossPrice] = useState('')
  const [planPayments, setPlanPayments] = useState('1')
  const [planProvider, setPlanProvider] = useState('')
  const [planRatio, setPlanRatio] = useState('1')
  const [planFeePercent, setPlanFeePercent] = useState('0')
  const [planSortOrder, setPlanSortOrder] = useState('0')

  const fetchData = useCallback(async () => {
    const supabase = createClient()
    const { data, error } = await supabase
      .from('products')
      .select(`*, payment_plans(*)`)
      .eq('tenant_id', tenantId)
      .order('name')

    setFallo(error?.message ?? null)
    if (!error) {
      setProducts((data ?? []) as ProductWithPlans[])
    }
    setLoading(false)
  }, [tenantId])

  useEffect(() => {
    fetchData()
  }, [fetchData])

  const openNewProduct = () => {
    setEditingProduct(null)
    setProductName('')
    setProductDesc('')
    setProductDuration('')
    setProductDialog(true)
  }

  const openEditProduct = (p: Product) => {
    setEditingProduct(p)
    setProductName(p.name)
    setProductDesc(p.description ?? '')
    setProductDuration(p.duration_months !== null && p.duration_months !== undefined ? String(p.duration_months) : '')
    setProductDialog(true)
  }

  const openNewPlan = (productId: string) => {
    setEditingPlan(null)
    setSelectedProductId(productId)
    setPlanName('')
    setPlanCode('')
    setPlanGrossPrice('')
    setPlanPayments('1')
    setPlanProvider('')
    setPlanRatio('1')
    setPlanFeePercent('0')
    setPlanSortOrder('0')
    setPlanDialog(true)
  }

  const openEditPlan = (plan: PaymentPlan) => {
    setEditingPlan(plan)
    setSelectedProductId(plan.product_id)
    setPlanName(plan.name)
    setPlanCode(plan.code ?? '')
    setPlanGrossPrice(String(plan.gross_price))
    setPlanPayments(String(plan.number_of_payments))
    setPlanProvider(plan.financing_provider ?? '')
    setPlanRatio(String(plan.cash_collection_ratio))
    setPlanFeePercent(String(plan.fee_percent ?? 0))
    setPlanSortOrder(String(plan.sort_order))
    setPlanDialog(true)
  }

  const handleSaveProduct = async () => {
    if (!productName) return
    setSubmitting(true)
    const supabase = createClient()

    const durationMonths = productDuration.trim() === '' ? null : parseInt(productDuration, 10)

    if (editingProduct) {
      const { error } = await supabase
        .from('products')
        .update({ name: productName, description: productDesc || null, duration_months: durationMonths })
        .eq('id', editingProduct.id)
        .eq('tenant_id', tenantId)

      if (error) {
        toast.error('Error al actualizar producto')
        setSubmitting(false)
        return
      }
      toast.success('Producto actualizado')
    } else {
      const { error } = await supabase.from('products').insert({
        name: productName,
        description: productDesc || null,
        duration_months: durationMonths,
        is_active: true,
        tenant_id: tenantId,
      })

      if (error) {
        toast.error('Error al crear producto', { description: error.message })
        setSubmitting(false)
        return
      }
      toast.success('Producto creado')
    }

    setSubmitting(false)
    setProductDialog(false)
    fetchData()
  }

  const handleSavePlan = async () => {
    if (!planName || !planGrossPrice || !selectedProductId) return
    setSubmitting(true)
    const supabase = createClient()

    const payload = {
      product_id: selectedProductId,
      name: planName,
      code: planCode || null,
      gross_price: parseFloat(planGrossPrice),
      number_of_payments: parseInt(planPayments),
      financing_provider: planProvider || null,
      cash_collection_ratio: parseFloat(planRatio),
      // % de coste de plataforma/pasarela sobre lo cobrado: referencia pública de la
      // comisión de plataforma para ventas manuales (base neta del motor de comisiones).
      fee_percent: planFeePercent.trim() === '' ? 0 : Math.min(100, Math.max(0, parseFloat(planFeePercent) || 0)),
      sort_order: parseInt(planSortOrder) || 0,
    }

    if (editingPlan) {
      const { error } = await supabase
        .from('payment_plans')
        .update(payload)
        .eq('id', editingPlan.id)
        .eq('tenant_id', tenantId)
      if (error) {
        toast.error('No se pudo guardar la forma de pago')
        setSubmitting(false)
        return
      }
      toast.success('Forma de pago actualizada')
    } else {
      const { error } = await supabase
        .from('payment_plans')
        .insert({ ...payload, is_active: true, tenant_id: tenantId })
      if (error) {
        toast.error('No se pudo crear la forma de pago', { description: error.message })
        setSubmitting(false)
        return
      }
      toast.success('Forma de pago creada')
    }

    setSubmitting(false)
    setPlanDialog(false)
    fetchData()
  }

  const toggleProductActive = async (p: Product) => {
    const supabase = createClient()
    const { error } = await supabase
      .from('products')
      .update({ is_active: !p.is_active })
      .eq('id', p.id)
      .eq('tenant_id', tenantId)
    if (error) toast.error('No se pudo cambiar el estado del producto', { description: error.message })
    fetchData()
  }

  const togglePlanActive = async (plan: PaymentPlan) => {
    const supabase = createClient()
    const { error } = await supabase
      .from('payment_plans')
      .update({ is_active: !plan.is_active })
      .eq('id', plan.id)
      .eq('tenant_id', tenantId)
    if (error) toast.error('No se pudo cambiar el estado del plan', { description: error.message })
    fetchData()
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Productos</h1>
          <p className="text-muted-foreground text-sm mt-1">Qué vendes, a qué precio y en cuántos pagos</p>
        </div>
        <Button onClick={openNewProduct}>
          <Plus /> Nuevo producto
        </Button>
      </div>

      {loading ? (
        <Skeleton className="h-48" />
      ) : fallo ? (
        <div className="rounded-lg border border-border p-8 text-center text-sm" role="alert">
          <p>No se han podido cargar los productos.</p>
          <p className="mt-1 text-xs text-muted-foreground">{fallo}</p>
          <button type="button" onClick={() => void fetchData()} className="mt-3 text-brand-400 hover:underline">
            Reintentar
          </button>
        </div>
      ) : products.length === 0 ? (
        <div className="rounded-lg border border-border p-10 text-center text-sm text-muted-foreground">
          Todavía no hay productos. Crea el primero para poder registrar ventas.
        </div>
      ) : (
        <div className="space-y-3">
          {products.map((product) => {
            const abierto = expandedProduct === product.id
            const planes = [...(product.payment_plans ?? [])].sort(
              (a, b) => Number(b.is_active) - Number(a.is_active) || a.sort_order - b.sort_order
            )
            const activos = planes.filter((pl) => pl.is_active)
            const precios = activos.map((pl) => Number(pl.gross_price))
            const desde = Math.min(...precios)
            const hasta = Math.max(...precios)
            const precio =
              precios.length > 0 &&
              (desde === hasta ? sinDecimales(desde) : `${sinDecimales(desde)} – ${sinDecimales(hasta)}`)
            return (
              <section key={product.id} className="overflow-hidden rounded-lg border border-border">
                <div className="flex items-center gap-3 pr-3 hover:bg-card/60">
                  <button
                    type="button"
                    aria-expanded={abierto}
                    onClick={() => setExpandedProduct(abierto ? null : product.id)}
                    className="flex min-w-0 flex-1 items-center gap-3 p-4 text-left"
                  >
                    <ChevronDown
                      className={cn(
                        'h-4 w-4 shrink-0 text-muted-foreground transition-transform',
                        abierto && 'rotate-180'
                      )}
                      aria-hidden
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{product.name}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {[
                          product.duration_months && `${formatNumber(product.duration_months)} meses`,
                          activos.length === 1 ? '1 forma de pago' : `${formatNumber(activos.length)} formas de pago`,
                          product.description,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                      {precio && <span className="mt-1 block text-sm tabular-nums sm:hidden">{precio}</span>}
                    </span>
                    {precio && <span className="hidden shrink-0 font-medium tabular-nums sm:block">{precio}</span>}
                  </button>
                  {!product.is_active && <Estado tono="gris">No se vende</Estado>}
                  <MenuFila
                    etiqueta={`Acciones de ${product.name}`}
                    acciones={[
                      { texto: 'Editar', onClick: () => openEditProduct(product) },
                      { texto: 'Añadir forma de pago', onClick: () => openNewPlan(product.id) },
                      {
                        texto: product.is_active ? 'Dejar de vender' : 'Volver a vender',
                        onClick: () => void toggleProductActive(product),
                      },
                    ]}
                  />
                </div>

                {abierto && (
                  <div className="space-y-3 border-t border-border p-4">
                    <Tabla
                      columnas={[
                        'Forma de pago',
                        'Precio',
                        'Pagos',
                        'Comisión de la plataforma',
                        'Comisiona sobre',
                        '',
                      ]}
                      minimo="min-w-[720px]"
                    >
                      {!planes.length && (
                        <FilaVacia columnas={6}>Sin formas de pago: este producto aún no se puede vender.</FilaVacia>
                      )}
                      {planes.map((plan) => (
                        <tr
                          key={plan.id}
                          className={cn(
                            'border-b border-border/50 last:border-0',
                            !plan.is_active && 'text-muted-foreground'
                          )}
                        >
                          <td className="p-3">
                            <button
                              type="button"
                              onClick={() => openEditPlan(plan)}
                              className="text-left font-medium hover:text-brand-400"
                            >
                              {plan.name}
                            </button>
                            <span className="ml-2">{!plan.is_active && <Estado tono="gris">Apagada</Estado>}</span>
                            {plan.financing_provider && (
                              <span className="block text-xs text-muted-foreground">{plan.financing_provider}</span>
                            )}
                          </td>
                          <td className="p-3 font-medium tabular-nums">{formatCurrency(plan.gross_price)}</td>
                          <td className="p-3 tabular-nums">{formatNumber(plan.number_of_payments)}</td>
                          <td className="p-3 tabular-nums text-muted-foreground">
                            {(plan.fee_percent ?? 0) > 0
                              ? `${formatNumber(Number(plan.fee_percent))} %`
                              : 'Sin indicar'}
                          </td>
                          <td className="p-3 tabular-nums text-muted-foreground">
                            {formatNumber(Number(plan.cash_collection_ratio) * 100)} % de lo cobrado
                          </td>
                          <td className="p-3">
                            <div className="flex justify-end">
                              <MenuFila
                                etiqueta={`Acciones de ${plan.name}`}
                                acciones={[
                                  { texto: 'Editar', onClick: () => openEditPlan(plan) },
                                  {
                                    texto: plan.is_active ? 'Apagar' : 'Encender',
                                    onClick: () => void togglePlanActive(plan),
                                  },
                                ]}
                              />
                            </div>
                          </td>
                        </tr>
                      ))}
                    </Tabla>
                    <Button size="sm" variant="outline" onClick={() => openNewPlan(product.id)}>
                      <Plus /> Añadir forma de pago
                    </Button>
                  </div>
                )}
              </section>
            )
          })}
        </div>
      )}

      <Plegado titulo="Extras y bonus" resumen="lo que se puede añadir a una venta">
        <ProductExtrasManager />
      </Plegado>

      {/* Product Dialog */}
      <Dialog open={productDialog} onOpenChange={setProductDialog}>
        <DialogContent className="bg-card border-border text-foreground max-w-md">
          <DialogHeader>
            <DialogTitle>{editingProduct ? 'Editar producto' : 'Nuevo producto'}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 mt-2">
            <div className="space-y-2">
              <Label>Nombre *</Label>
              <Input
                value={productName}
                onChange={(e) => setProductName(e.target.value)}
                className="bg-muted border-border"
              />
            </div>
            <div className="space-y-2">
              <Label>Descripción</Label>
              <Textarea
                value={productDesc}
                onChange={(e) => setProductDesc(e.target.value)}
                className="bg-muted border-border min-h-[80px]"
              />
            </div>
            <div className="space-y-2">
              <Label>Duración (meses)</Label>
              <Input
                type="number"
                min="0"
                value={productDuration}
                onChange={(e) => setProductDuration(e.target.value)}
                className="bg-muted border-border"
                placeholder="Ej. 6"
              />
            </div>
            <div className="flex justify-end gap-3">
              <Button variant="outline" onClick={() => setProductDialog(false)} disabled={submitting}>
                Cancelar
              </Button>
              <Button onClick={handleSaveProduct} disabled={submitting || !productName}>
                {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Guardar'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Plan Dialog */}
      <Dialog open={planDialog} onOpenChange={setPlanDialog}>
        <DialogContent className="bg-card border-border text-foreground max-w-md">
          <DialogHeader>
            <DialogTitle>{editingPlan ? 'Editar forma de pago' : 'Nueva forma de pago'}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 mt-2">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label>Nombre *</Label>
                <Input
                  value={planName}
                  onChange={(e) => setPlanName(e.target.value)}
                  className="bg-muted border-border"
                  placeholder="1 pago"
                />
              </div>
              <div className="space-y-2">
                <Label>Código interno</Label>
                <Input
                  value={planCode}
                  onChange={(e) => setPlanCode(e.target.value)}
                  className="bg-muted border-border"
                  placeholder="1PAY"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label>Precio total *</Label>
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  value={planGrossPrice}
                  onChange={(e) => setPlanGrossPrice(e.target.value)}
                  className="bg-muted border-border"
                />
              </div>
              <div className="space-y-2">
                <Label>Número de pagos</Label>
                <Input
                  type="number"
                  min="1"
                  value={planPayments}
                  onChange={(e) => setPlanPayments(e.target.value)}
                  className="bg-muted border-border"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label>Financiera</Label>
                <Input
                  value={planProvider}
                  onChange={(e) => setPlanProvider(e.target.value)}
                  className="bg-muted border-border"
                  placeholder="Sequra"
                />
              </div>
              <div className="space-y-2">
                <Label>Parte que comisiona (0 a 1)</Label>
                <Input
                  type="number"
                  min="0"
                  max="1"
                  step="0.01"
                  value={planRatio}
                  onChange={(e) => setPlanRatio(e.target.value)}
                  className="bg-muted border-border"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label>Posición en la lista</Label>
                <Input
                  type="number"
                  min="0"
                  value={planSortOrder}
                  onChange={(e) => setPlanSortOrder(e.target.value)}
                  className="bg-muted border-border"
                />
              </div>
              <div className="space-y-2">
                <Label>Comisión plataforma (%)</Label>
                <Input
                  type="number"
                  min="0"
                  max="100"
                  step="0.01"
                  value={planFeePercent}
                  onChange={(e) => setPlanFeePercent(e.target.value)}
                  className="bg-muted border-border"
                />
                <p className="text-xs text-muted-foreground">
                  Lo que se queda la plataforma de pago. Se resta antes de calcular la comisión del equipo en los cobros
                  apuntados a mano.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-3">
              <Button variant="outline" onClick={() => setPlanDialog(false)} disabled={submitting}>
                Cancelar
              </Button>
              <Button onClick={handleSavePlan} disabled={submitting || !planName || !planGrossPrice}>
                {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Guardar'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
