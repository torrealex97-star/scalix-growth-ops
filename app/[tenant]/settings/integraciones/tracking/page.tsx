'use client'

import { TrackingAtribucion } from '@/components/tracking/TrackingAtribucion'
import { useTenant } from '@/lib/tenant-context'

export default function TrackingAtribucionPage() {
  const tenant = useTenant()
  return <TrackingAtribucion tenant={tenant} />
}
