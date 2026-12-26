'use client';

import { useState, useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { Mail, LogIn, CheckCircle2 } from 'lucide-react';

export function AuthGate({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isPublicCustomerRoute = pathname?.startsWith('/c/');

  const [checking, setChecking] = useState(true);
  const [authenticated, setAuthenticated] = useState(false);
  const [email, setEmail] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (isPublicCustomerRoute) {
      setChecking(false);
      return;
    }

    const supabase = createClient();
    supabase.auth.getSession().then(({ data }) => {
      setAuthenticated(Boolean(data.session));
      setChecking(false);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      setAuthenticated(Boolean(session));
    });

    return () => {
      listener.subscription.unsubscribe();
    };
  }, [isPublicCustomerRoute]);

  if (isPublicCustomerRoute) return <>{children}</>;
  if (checking) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-white text-sm text-slate-500">
        Loading UdhaarBook...
      </div>
    );
  }
  if (authenticated) return <>{children}</>;

  const handleGoogleLogin = async () => {
    setError('');
    const supabase = createClient();
    const { error: err } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.origin },
    });
    if (err) setError(err.message);
  };

  const handleEmailOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const supabase = createClient();
    const { error: err } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: { emailRedirectTo: window.location.origin },
    });
    if (err) setError(err.message);
    else setOtpSent(true);
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-slate-50 p-6">
      <div className="w-full max-w-sm bg-white rounded-3xl p-6 shadow-sm border border-slate-200 space-y-5">
        <div className="text-center space-y-2">
          <img
            src="/logo.jpg"
            alt="UdhaarBook"
            className="h-16 w-16 mx-auto rounded-2xl object-cover border border-slate-200"
          />
          <h1 className="text-xl font-extrabold text-slate-900">
            Udhaar<span className="text-emerald-600">Book</span>
          </h1>
          <p className="text-xs text-slate-500">
            Apna khata dekhne ke liye login karein
          </p>
        </div>

        <button
          onClick={handleGoogleLogin}
          className="w-full flex items-center justify-center gap-2 py-3 bg-slate-900 hover:bg-slate-800 text-white rounded-xl font-semibold text-sm"
        >
          <LogIn className="h-4 w-4" />
          Continue with Google
        </button>

        <div className="relative text-center">
          <span className="bg-white px-2 text-[11px] text-slate-400 relative z-10">ya Email se</span>
          <div className="absolute inset-x-0 top-1/2 border-t border-slate-200" />
        </div>

        {otpSent ? (
          <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800 flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>Login link aapke email par bhej diya gaya hai!</span>
          </div>
        ) : (
          <form onSubmit={handleEmailOtp} className="space-y-2.5">
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Apna email daalein..."
              className="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-sm"
            />
            <button
              type="submit"
              className="w-full flex items-center justify-center gap-2 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-semibold text-sm"
            >
              <Mail className="h-4 w-4" />
              Email Login Link Bhejein
            </button>
          </form>
        )}

        {error && <p className="text-xs text-rose-600 text-center">{error}</p>}
      </div>
    </div>
  );
}
