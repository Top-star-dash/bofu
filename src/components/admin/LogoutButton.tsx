"use client";

import { useState } from "react";
import AdminToast from "./AdminToast";

export default function LogoutButton() {
  const [error, setError] = useState("");

  async function logout() {
    try {
      const response = await fetch("/api/admin/logout", { method: "POST" });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        setError(data.message || "退出登录失败");
        return;
      }
      // 硬跳转，避免软导航仍带着已清 cookie 前的后台缓存
      window.location.assign("/admin/login");
    } catch {
      setError("网络异常，请稍后重试");
    }
  }

  return (
    <>
      <AdminToast
        message={error}
        type="error"
        onClose={() => setError("")}
      />
      <button className="admin-btn secondary" type="button" onClick={logout}>
        退出登录
      </button>
    </>
  );
}
