import {
  Armchair,
  Baby,
  Briefcase,
  Car,
  Cog,
  Factory,
  Home,
  Laptop,
  Package,
  Shirt,
  Smartphone,
  Sparkles,
  Sprout,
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
    case 'vehicle_parts':
      return <Cog className={className} />;
    case 'property':
      return <Home className={className} />;
    case 'furniture':
      return <Armchair className={className} />;
    case 'fashion':
      return <Shirt className={className} />;
    case 'health_beauty':
      return <Sparkles className={className} />;
    case 'babies_kids':
      return <Baby className={className} />;
    case 'agriculture':
      return <Sprout className={className} />;
    case 'commercial_equipment':
      return <Factory className={className} />;
    case 'jobs':
      return <Briefcase className={className} />;
    case 'services':
      return <Wrench className={className} />;
    default:
      return <Package className={className} />;
  }
}
