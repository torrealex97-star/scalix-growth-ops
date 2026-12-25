import { ConectarAppPanel } from '@/components/settings/ConectarAppPanel'

export default async function ConectarAppPage({ params }: { params: Promise<{ tenant: string }> }) {
  return <ConectarAppPanel tenant={(await params).tenant} />
}
