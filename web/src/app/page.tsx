import { redirect } from 'next/navigation';

// verify.iinovontrutag.com/ on its own: customers land on "How to check a product" (staff sign in at /admin or /super-admin).
export default function Home() {
  redirect('/help');
}
