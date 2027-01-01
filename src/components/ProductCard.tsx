import React from 'react';
import { Heart, ShoppingCart, Store } from 'lucide-react';
import type { Product } from '../types/marketplace';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import { useWishlist } from '../context/WishlistContext';
import { SafeAssetImage } from './SafeAssetImage';
import { VerifiedBadge } from './VerifiedBadge';
import { PromoTagGraphic } from './PromoTagGraphic';
import { getCampaignTheme } from '../utils/campaignTheme';

interface ProductCardProps {
  product: Product;
  onNavigate: (path: string) => void;
}

export function ProductCard({ product, onNavigate }: ProductCardProps) {
  const { user } = useAuth();
  const { addToCart } = useCart();
  const { isWishlisted, toggleWishlist } = useWishlist();
  const saved = isWishlisted(product.id);

  const sortedTiers = product.quantityTiers && product.quantityTiers.length > 0
    ? [...product.quantityTiers].sort((a, b) => b.discountPercent - a.discountPercent)
    : [];
  const bestTier = sortedTiers[0] || null;
  const minQtyTier = product.quantityTiers && product.quantityTiers.length > 0
    ? [...product.quantityTiers].sort((a, b) => a.minQty - b.minQty)[0]
    : null;

  const handleToggleWishlist = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!user) {
      onNavigate('/login');
      return;
    }
    if (user.role !== 'buyer') return;
    await toggleWishlist(product.id);
  };

  return (
    <article className="group bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md">
      <div className="relative h-32 sm:h-44 lg:h-48 w-full bg-slate-100 overflow-hidden shrink-0">
        <button
          type="button"
          onClick={() => onNavigate(`/product/${product.id}`)}
          className="block w-full h-full text-left"
        >
          <SafeAssetImage
            src={product.images[0] || ''}
            alt={product.title}
            fallbackTitle={product.title}
            fallbackSubtitle={product.categoryName}
            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
          />
        </button>
        {product.activePromo && (
          <PromoTagGraphic
            discountPercent={product.activePromo.discountPercent}
            campaignType={product.activePromo.campaignType}
            title={product.activePromo.title}
            size="sm"
            className="absolute top-2 left-2 z-10 pointer-events-none"
          />
        )}
        {(!user || user.role === 'buyer') && (
          <button
            type="button"
            onClick={handleToggleWishlist}
            aria-label={saved ? `Remove ${product.title} from wishlist` : `Save ${product.title} to wishlist`}
            title={saved ? 'Saved to wishlist' : 'Save for price-drop alerts'}
            className={`absolute top-2 right-2 z-10 w-8 h-8 rounded-full flex items-center justify-center shadow-sm border transition-colors ${
              saved
                ? 'bg-rose-500 border-rose-500 text-white'
                : 'bg-white/90 hover:bg-white border-slate-200 text-slate-600 hover:text-rose-500'
            }`}
          >
            <Heart className={`w-4 h-4 ${saved ? 'fill-current' : ''}`} />
          </button>
        )}
      </div>

      <div className="p-2.5 sm:p-4 flex-1 flex flex-col justify-between gap-2 sm:gap-3">
        <div>
          <div className="flex items-center gap-1.5 text-[10px] sm:text-xs text-slate-500 truncate">
            <span className="truncate">{product.categoryName}</span>
            <span aria-hidden="true">·</span>
            <span className="shrink-0">{product.stock > 0 ? `${product.stock} left` : 'Sold out'}</span>
          </div>

          <button
            type="button"
            onClick={() => onNavigate(`/product/${product.id}`)}
            className="mt-1 text-left block w-full"
          >
            <h3 className="font-display text-xs sm:text-base font-semibold text-slate-900 group-hover:text-[#F97316] transition-colors line-clamp-1">
              {product.title}
            </h3>
          </button>

          <p className="hidden sm:line-clamp-2 mt-1 text-xs text-slate-600">{product.description}</p>
          {((product.sizes && product.sizes.length > 0) || (product.colors && product.colors.length > 0)) && (
            <div className="mt-1.5 flex flex-wrap gap-1.5 text-[10px] font-medium text-slate-600">
              {product.sizes && product.sizes.length > 0 && (
                <span className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200">
                  Sizes: {product.sizes.slice(0, 3).join(', ')}
                  {product.sizes.length > 3 ? ` +${product.sizes.length - 3}` : ''}
                </span>
              )}
              {product.colors && product.colors.length > 0 && (
                <span className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200">
                  Colors: {product.colors.slice(0, 3).join(', ')}
                  {product.colors.length > 3 ? ` +${product.colors.length - 3}` : ''}
                </span>
              )}
            </div>
          )}
          {bestTier && minQtyTier && (
            <p className="mt-1.5 text-[11px] font-medium text-emerald-700 truncate">
              Bulk save: up to {bestTier.discountPercent}% off ({minQtyTier.minQty}+ units)
            </p>
          )}
        </div>

        {/* Mandatory Seller Profile Link & Identification */}
        {product.seller && (
          <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-1.5">
            <button
              type="button"
              onClick={() => onNavigate(`/seller/${product.seller!.userId}`)}
              title={`Visit ${product.seller.businessName} storefront`}
              className="flex items-center gap-1.5 min-w-0 text-left hover:text-[#F97316] transition-colors"
            >
              {product.seller.storefrontImage ? (
                <SafeAssetImage
                  src={product.seller.storefrontImage}
                  alt={product.seller.businessName}
                  compact
                  className="w-5 h-5 rounded-full object-cover border border-slate-200 shrink-0"
                />
              ) : (
                <div className="w-5 h-5 rounded-full bg-[#0B1F3A] text-white flex items-center justify-center shrink-0">
                  <Store className="w-3 h-3" />
                </div>
              )}
              <span className="text-[11px] sm:text-xs font-medium text-slate-700 hover:text-[#F97316] truncate">
                {product.seller.businessName}
              </span>
            </button>
            {product.seller.verifiedBadge && <VerifiedBadge />}
          </div>
        )}

        <div className="pt-1 sm:pt-2 flex items-center justify-between gap-1.5 sm:gap-2">
          <div className="min-w-0">
            {product.activePromo ? (
              <>
                <div className="flex flex-wrap items-baseline gap-x-1.5">
                  <span className="text-xs sm:text-base font-mono font-bold text-[#EA580C] tabular-nums">
                    GHS {product.activePromo.discountedPrice.toFixed(2)}
                  </span>
                  <span className="text-[10px] sm:text-xs font-mono text-slate-400 line-through tabular-nums">
                    GHS {product.price.toFixed(2)}
                  </span>
                </div>
                <p className="text-[10px] font-semibold text-emerald-700 truncate">
                  {getCampaignTheme(product.activePromo.campaignType, product.activePromo.title).shortSaleLabel} · Auto-applied
                </p>
              </>
            ) : (
              <span className="text-xs sm:text-base font-mono font-bold text-[#0B1F3A] tabular-nums block">
                GHS {product.price.toFixed(2)}
              </span>
            )}
          </div>
          <button
            type="button"
            disabled={product.stock <= 0}
            onClick={() => {
              const defaultVariant = [
                product.sizes?.[0] ? `Size: ${product.sizes[0]}` : '',
                product.colors?.[0] ? `Color: ${product.colors[0]}` : '',
                product.variations[0] || '',
              ]
                .filter(Boolean)
                .join(' · ');
              addToCart(product, 1, defaultVariant);
            }}
            className="inline-flex items-center justify-center gap-1 px-2 sm:px-3 min-h-[38px] sm:min-h-[40px] rounded-lg bg-[#0B1F3A] hover:bg-[#F97316] disabled:bg-slate-200 disabled:text-slate-400 text-white text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
          >
            <ShoppingCart className="w-3.5 h-3.5" />
            <span className="sm:hidden">{product.stock > 0 ? 'Add' : 'Out'}</span>
            <span className="hidden sm:inline">{product.stock > 0 ? 'Add to Cart' : 'Sold Out'}</span>
          </button>
        </div>
      </div>
    </article>
  );
}
