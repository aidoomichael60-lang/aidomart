import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiRequest, subscribeDataChanged } from '../lib/api';
import { useAuth } from './AuthContext';
import type { WishlistItem } from '../types/marketplace';

interface WishlistContextValue {
  items: WishlistItem[];
  productIds: Set<number>;
  loading: boolean;
  isWishlisted: (productId: number) => boolean;
  toggleWishlist: (productId: number) => Promise<{ saved: boolean; message: string } | null>;
  removeFromWishlist: (productId: number) => Promise<void>;
  refreshWishlist: () => Promise<void>;
}

const WishlistContext = createContext<WishlistContextValue | undefined>(undefined);

export function WishlistProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [items, setItems] = useState<WishlistItem[]>([]);
  const [productIds, setProductIds] = useState<Set<number>>(new Set());
  const [loading, setLoading] = useState(false);

  const refreshWishlist = useCallback(async () => {
    if (!user || user.role !== 'buyer') {
      setItems([]);
      setProductIds(new Set());
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<{ items: WishlistItem[]; productIds: number[] }>('/api/buyer/wishlist');
      setItems(res.items || []);
      setProductIds(new Set(res.productIds || []));
    } catch {
      // ignore transient load failure
    } finally {
      setLoading(false);
    }
  }, [user?.id, user?.role]);

  useEffect(() => {
    refreshWishlist();
  }, [refreshWishlist]);

  useEffect(() => {
    if (user?.role !== 'buyer') return undefined;
    return subscribeDataChanged(() => {
      refreshWishlist();
    });
  }, [user?.role, refreshWishlist]);

  const isWishlisted = useCallback(
    (productId: number) => productIds.has(productId),
    [productIds]
  );

  const toggleWishlist = useCallback(
    async (productId: number) => {
      if (!user || user.role !== 'buyer') {
        return null;
      }
      const res = await apiRequest<{ saved: boolean; productId: number; message: string }>(
        `/api/buyer/wishlist/${productId}/toggle`,
        { method: 'POST', body: {} }
      );
      setProductIds((prev) => {
        const next = new Set(prev);
        if (res.saved) next.add(productId);
        else next.delete(productId);
        return next;
      });
      await refreshWishlist();
      return { saved: res.saved, message: res.message };
    },
    [user, refreshWishlist]
  );

  const removeFromWishlist = useCallback(
    async (productId: number) => {
      if (!user || user.role !== 'buyer') return;
      await apiRequest(`/api/buyer/wishlist/${productId}`, { method: 'DELETE' });
      setProductIds((prev) => {
        const next = new Set(prev);
        next.delete(productId);
        return next;
      });
      setItems((prev) => prev.filter((item) => item.id !== productId));
    },
    [user]
  );

  return (
    <WishlistContext.Provider
      value={{
        items,
        productIds,
        loading,
        isWishlisted,
        toggleWishlist,
        removeFromWishlist,
        refreshWishlist,
      }}
    >
      {children}
    </WishlistContext.Provider>
  );
}

export function useWishlist() {
  const ctx = useContext(WishlistContext);
  if (!ctx) {
    throw new Error('useWishlist must be used within WishlistProvider');
  }
  return ctx;
}
