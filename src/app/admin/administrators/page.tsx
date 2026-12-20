import { redirect } from 'next/navigation';

export default function AdminAdministratorsRedirectPage() {
  redirect('/admin?tab=team');
}
