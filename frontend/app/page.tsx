"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { FullPageLoading } from "@/components/app-shell";
import { goHome, useAuth } from "@/lib/auth";

export default function Home() {
  const { user, loading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (loading) return;
    if (user) goHome(user.role, user, router.replace);
    else router.replace("/login");
  }, [user, loading, router]);

  return <FullPageLoading label={user ? "Opening dashboard" : "Loading"} />;
}
