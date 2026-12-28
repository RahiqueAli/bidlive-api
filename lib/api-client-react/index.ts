import { useInfiniteQuery, useQuery, useMutation, UseQueryOptions } from "@tanstack/react-query";

// ============================================================
// Configuration
// ============================================================

let _baseUrl = "";
let _authTokenGetter: (() => string | null) | null = null;

export function setBaseUrl(url: string) {
  _baseUrl = url;
}

export function setAuthTokenGetter(getter: () => string | null) {
  _authTokenGetter = getter;
}

export async function apiFetch<T>(path: string, options?: RequestInit): Promise<T> {
  const token = _authTokenGetter?.();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options?.headers as Record<string, string>),
  };
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }
  const res = await fetch(`${_baseUrl}${path}`, {
    ...options,
    headers,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body?.message || `Request failed: ${res.status}`);
  }
  return res.json();
}

// ============================================================
// Types
// ============================================================

export interface User {
  id: number;
  name: string;
  email: string;
  totalBids: number;
  auctionsWon: number;
  createdAt: string;
}

export interface Auction {
  id: string;
  title: string;
  description: string;
  images: string[];
  category: string;
  condition: string;
  startingBid: number;
  currentBid: number;
  bidCount: number;
  highestBidderId: number | null;
  highestBidderName: string | null;
  status: "active" | "upcoming" | "ended";
  startTime: string;
  endTime: string;
  sellerId: number;
  sellerName: string;
  createdAt: string;
}

export interface Bid {
  id: string;
  auctionId: string;
  userId: number;
  userName: string;
  amount: number;
  createdAt: string;
}

export interface AuctionStats {
  totalAuctions: number;
  activeAuctions: number;
  categories: { name: string; count: number }[];
}

export interface Notification {
  id: string;
  userId: number;
  type: NotificationType;
  title: string;
  message: string;
  auctionId?: string;
  read: boolean;
  createdAt: string;
}

export type ListAuctionsStatus = "active" | "upcoming" | "ended";

export type NotificationType =
  | "order"
  | "outbid"
  | "auction_won"
  | "auction_ending"
  | "payment_success"
  | "general";

// ============================================================
// Auth Hooks
// ============================================================

export function useGetMe(options?: { query?: Partial<UseQueryOptions<User>> }) {
  return useQuery<User>({
    queryKey: ["/api/auth/me"],
    queryFn: () => apiFetch<User>("/api/auth/me"),
    ...options?.query,
  });
}

export function useLogin() {
  return useMutation({
    mutationFn: (data: { email: string; password: string }) =>
      apiFetch<{ token: string; user: Pick<User, "name" | "id" | "email"> }>("/api/auth/login", {
        method: "POST",
        body: JSON.stringify(data),
      }),
  });
}

export function useRegister() {
  return useMutation({
    mutationFn: (data: { name: string; email: string; password: string }) =>
      apiFetch<{ token: string; user: Pick<User, "name" | "id" | "email"> }>("/api/auth/register", {
        method: "POST",
        body: JSON.stringify(data),
      }),
  });
}

// ============================================================
// Auction Hooks
// ============================================================

interface ListAuctionsParams {
  search?: string;
  status?: ListAuctionsStatus;
  category?: string;
  limit?: number;
}

interface AuctionPage {
  auctions: Auction[];
  nextOffset: number | null;
}

export function useListAuctions(params: ListAuctionsParams) {
  return useInfiniteQuery({
    queryKey: ["/api/auctions", params],
    initialPageParam: 0,
    refetchInterval: 15000,
    queryFn: ({ pageParam, signal }) => {
      const query = new URLSearchParams({ offset: String(pageParam) });
      if (params.search) query.set("search", params.search);
      if (params.status) query.set("status", params.status);
      if (params.category) query.set("category", params.category);
      if (params.limit) query.set("limit", String(params.limit));
      return apiFetch<AuctionPage>("/api/auctions?" + query.toString(), { signal });
    },
    getNextPageParam: page => page.nextOffset,
    select: ({ pages }) => {
      // A new listing can shift offsets between requests. Keep one card per auction.
      const items = new Map<string, Auction>();
      for (const page of pages) {
        for (const auction of page.auctions) items.set(auction.id, auction);
      }
      return Array.from(items.values());
    },
  });
}

export function useGetAuction(id: string, options?: { query?: Partial<UseQueryOptions<Auction>> }) {
  return useQuery<Auction>({
    queryKey: [`/api/auctions/${id}`],
    refetchInterval: 5000,
    queryFn: () => apiFetch<Auction>(`/api/auctions/${id}`),
    ...options?.query,
  });
}

interface GetAuctionBidsParams {
  limit?: number;
}

export function useGetAuctionBids(
  id: string,
  params?: GetAuctionBidsParams,
  options?: { query?: Partial<UseQueryOptions<Bid[]>> }
) {
  const searchParams = new URLSearchParams();
  if (params?.limit) searchParams.set("limit", String(params.limit));
  const qs = searchParams.toString();
  const path = `/api/auctions/${id}/bids${qs ? `?${qs}` : ""}`;

  return useQuery<Bid[]>({
    queryKey: [`/api/auctions/${id}/bids`, params],
    queryFn: () => apiFetch<Bid[]>(path),
    ...options?.query,
  });
}

export function usePlaceBid() {
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: { amount: number } }) =>
      apiFetch<Bid>(`/api/auctions/${id}/bids`, {
        method: "POST",
        body: JSON.stringify(data),
      }),
  });
}

export function useGetAuctionStats() {
  return useQuery<AuctionStats>({
    queryKey: ["/api/auctions/stats"],
    queryFn: () => apiFetch<AuctionStats>("/api/auctions/stats"),
  });
}

// ============================================================
// Wishlist Hooks
// ============================================================

export function useGetWishlist() {
  return useQuery<Auction[]>({
    queryKey: ["/api/auctions/wishlist"],
    queryFn: () => apiFetch<Auction[]>("/api/auctions/wishlist"),
  });
}

export function useAddToWishlist() {
  return useMutation({
    mutationFn: ({ data }: { data: { auctionId: string } }) =>
      apiFetch<{ success: boolean }>("/api/auctions/wishlist", {
        method: "POST",
        body: JSON.stringify(data),
      }),
  });
}

export function useRemoveFromWishlist() {
  return useMutation({
    mutationFn: ({ id }: { id: string }) =>
      apiFetch<{ success: boolean }>(`/api/auctions/wishlist/${id}`, {
        method: "DELETE",
      }),
  });
}

// ============================================================
// Notification Hooks
// ============================================================

export function useGetNotifications() {
  return useQuery<Notification[]>({
    queryKey: ["/api/notifications"],
    refetchInterval: 30000,
    queryFn: () => apiFetch<Notification[]>("/api/notifications"),
  });
}

export function useMarkNotificationRead() {
  return useMutation({
    mutationFn: ({ id }: { id: string }) =>
      apiFetch<{ success: boolean }>(`/api/notifications/${id}/read`, {
        method: "POST",
      }),
  });
}

export function useMarkAllNotificationsRead() {
  return useMutation({
    mutationFn: () =>
      apiFetch<{ success: boolean }>("/api/notifications/read-all", {
        method: "POST",
      }),
  });
}
