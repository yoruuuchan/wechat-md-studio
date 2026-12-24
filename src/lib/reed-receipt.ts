import { toast } from 'sonner'
import { t } from './i18n'

export function showPackageReceipt(
  action: 'imported' | 'exported',
  count: number,
  result: { imageCount: number; missingImages: number; missingTemplates: number },
) {
  const { imageCount, missingImages, missingTemplates } = result
  const report = missingImages || missingTemplates ? toast.warning : toast.success
  const description = [
    missingImages ? t('reed.missing', { n: missingImages }) : '',
    missingTemplates ? t('reed.missingTemplates', { n: missingTemplates }) : '',
    action === 'imported' && imageCount ? t('reed.localNote') : '',
  ].filter(Boolean).join(' ')
  report(t(`reed.${action}`, { n: count, images: imageCount }), { description, duration: description ? 10000 : 4000 })
}
