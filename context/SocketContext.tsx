import React, { useEffect } from "react";
import { io } from "socket.io-client";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "./AuthContext";
import { apiOrigin } from "@/constants/api";

// Bids are written once over HTTP. Socket events refresh the server's authoritative state.
export function SocketProvider({ children }: { children: React.ReactNode }) {
  const { token, isAuthenticated } = useAuth();
  const cache = useQueryClient();
  useEffect(() => {
    if (!token || !isAuthenticated) return;
    const socket = io(apiOrigin || undefined, { path: "/api/socket.io", transports: ["websocket"], auth: { token } });
    const refresh = (key: string) => void cache.invalidateQueries({ queryKey: [key] });
    const catalog = () => {
      refresh("/api/auctions");
      refresh("/api/auctions/stats");
      refresh("/api/auctions/wishlist");
    };
    function update({ auctionId }: { auctionId: string }) {
      catalog();
      refresh("/api/auctions/" + auctionId);
      refresh("/api/auctions/" + auctionId + "/bids");
      refresh("/api/auth/me");
    }
    socket.on("connect", () => void cache.invalidateQueries());
    socket.on("auction_created", catalog);
    socket.on("bid_updated", update);
    socket.on("auction_ended", payload => {
      update(payload);
      refresh("/api/orders");
    });
    socket.on("orders_changed", () => refresh("/api/orders"));
    socket.on("notifications_changed", () => refresh("/api/notifications"));
    return () => { socket.disconnect(); };
  }, [cache, isAuthenticated, token]);

  return <>{children}</>;
}
