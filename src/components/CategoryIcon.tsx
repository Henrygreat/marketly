import {
  Armchair,
  Car,
  Home,
  Laptop,
  Package,
  Shirt,
  Smartphone,
  Wrench,
} from 'lucide-react';
import type { CategorySlug } from '@/lib/types';

export function CategoryIcon({
  category,
  className = 'h-5 w-5',
}: {
  category: CategorySlug | string;
  className?: string;
}) {
  switch (category) {
    case 'phones':
      return <Smartphone className={className} />;
    case 'electronics':
      return <Laptop className={className} />;
    case 'vehicles':
      return <Car className={className} />;
    case 'property':
      return <Home className={className} />;
    case 'furniture':
      return <Armchair className={className} />;
    case 'fashion':
      return <Shirt className={className} />;
    case 'services':
      return <Wrench className={className} />;
    default:
      return <Package className={className} />;
  }
}
