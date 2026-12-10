import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";

export const Route = createFileRoute("/dining")({
  component: function LegacyDiningRedirect() {
    const navigate = useNavigate();
    useEffect(() => {
      navigate({ to: "/memories", search: { tab: "places" }, replace: true });
    }, [navigate]);
    return null;
  },
});
