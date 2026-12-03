"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { FullPageLoading } from "@/components/app-shell";
import { homeFor, useAuth } from "@/lib/auth";

export default function Home() {
  const { user, loading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (loading) return;
    router.replace(user ? homeFor(user.role, user) : "/login");
  }, [user, loading, router]);

  return <FullPageLoading />;
}
