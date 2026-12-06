"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function LeaveManagementRedirect() {
  const router = useRouter();
  useEffect(() => {
    router.replace("/admin/requests");
  }, [router]);
  return null;
}
