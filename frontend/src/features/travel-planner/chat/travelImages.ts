export const travelImages = {
  sea: '/travel-images/sea.jpg',
  mountains: '/travel-images/mountains.jpg',
  nature: '/travel-images/nature.jpg',
  city: '/travel-images/city.jpg',
  kazan: '/travel-images/kazan.jpg',
  train: '/travel-images/train.jpg',
} as const;

export const optionImages: Record<string, string> = {
  'Море': travelImages.sea,
  'Горы': travelImages.mountains,
  'Города': travelImages.city,
  'Город': travelImages.city,
  'Природа': travelImages.nature,
};
