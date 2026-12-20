import { AlertCircle, LoaderCircle } from 'lucide-react'
export function ErrorAlert({ message }: { message: string }) {
  return <div role="alert" className="error-alert"><AlertCircle size={18} aria-hidden="true" /><span>{message}</span></div>
}
export function Loading({ label = 'Chargement de vos projets…' }: { label?: string }) {
  return <div className="loading-state" role="status"><LoaderCircle className="animate-spin" size={24} aria-hidden="true" /><span>{label}</span></div>
}
