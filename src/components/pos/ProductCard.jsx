import React from 'react';
import { Image } from '@/components/ui/image';
import { formatUZS } from '@/lib/pos';
import { posThumbnailFor } from '@/lib/pos-thumbnails';
import { productPhotoFallbackFor } from '@/lib/product-photos';

function ProductCard({ product, shopId, stockQuantity = null, onAdd, disabled = false, priority = false, eagerImages = false }) {
  const [failedThumbnail, setFailedThumbnail] = React.useState(null);
  const thumbnail = posThumbnailFor(product, shopId);
  const useThumbnail = Boolean(thumbnail && thumbnail !== failedThumbnail);
  const fallbackPhoto = !product.image_url && productPhotoFallbackFor(product.id);
  const imageSrc = useThumbnail ? thumbnail : product.image_url || fallbackPhoto;
  const stock = Number.isFinite(stockQuantity) ? String(stockQuantity) : null;

  return (
    <button
      type="button"
      onClick={() => onAdd(product)}
      disabled={disabled}
      aria-label={`${product.name}, ${formatUZS(product.price)}. Buyurtmaga qo‘shish`}
      aria-description={stock === null ? undefined : `Do‘kon qoldig‘i: ${stock}`}
      className="odina-product-card odina-workbench-product group relative text-left bg-card rounded-2xl overflow-hidden border border-border transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 touch-manipulation select-none disabled:cursor-not-allowed disabled:opacity-50"
    >
      <div className="odina-product-photo relative aspect-square bg-white overflow-hidden">
        {imageSrc ? (
          <Image
            src={imageSrc}
            loading={priority || eagerImages ? 'eager' : 'lazy'}
            decoding={eagerImages && useThumbnail ? 'sync' : 'async'}
            onError={useThumbnail ? () => setFailedThumbnail(thumbnail) : undefined}
            alt={product.name}
            fittingType={fallbackPhoto ? 'fit' : 'fill'}
            className="w-full h-full"
            style={fallbackPhoto ? { objectFit: 'contain', backgroundColor: '#fff' } : undefined}
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-4xl font-display text-muted-foreground/40">
            {product.name.charAt(0)}
          </div>
        )}
      </div>
      <div className="odina-product-info p-3 sm:p-3.5">
        <div className="odina-product-name text-sm font-semibold leading-snug min-h-[2.5rem]">
          {product.name}{stock !== null && <> <span className="inline-block whitespace-nowrap text-[11px] font-normal tabular-nums text-neutral-500 dark:text-neutral-400"
            title={`Do‘kon qoldig‘i: ${stock}`}>({stock})</span></>}
        </div>
        <div className="odina-product-meta">
          <span className="odina-product-price">{formatUZS(product.price)}{product.sale_unit === 'gram' ? ' / kg' : ''}</span>
        </div>
      </div>
    </button>
  );
}
export default React.memo(ProductCard);
