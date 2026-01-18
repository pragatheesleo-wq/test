import { useEffect } from 'react';
import { usePublicBrandingSettings } from '@/hooks/usePublicBrandingSettings';

export const DynamicHead: React.FC = () => {
  const { settings, isLoading } = usePublicBrandingSettings();

  useEffect(() => {
    if (isLoading) return;

    // Update document title
    const siteTitle = settings.site_title || settings.site_name || 'Affiliate Platform';
    document.title = siteTitle;

    // Update meta tags
    const ogTitle = document.querySelector('meta[property="og:title"]');
    if (ogTitle) {
      ogTitle.setAttribute('content', siteTitle);
    }

    // Update favicon
    const faviconUrl = settings.site_favicon_url;
    if (faviconUrl) {
      // Remove existing favicons
      const existingFavicons = document.querySelectorAll('link[rel="icon"], link[rel="shortcut icon"]');
      existingFavicons.forEach(el => el.remove());

      // Add new favicon
      const link = document.createElement('link');
      link.rel = 'icon';
      link.href = faviconUrl;
      
      // Determine type based on URL
      if (faviconUrl.includes('.svg')) {
        link.type = 'image/svg+xml';
      } else if (faviconUrl.includes('.png')) {
        link.type = 'image/png';
      } else if (faviconUrl.includes('.ico')) {
        link.type = 'image/x-icon';
      } else {
        link.type = 'image/png'; // Default to PNG
      }
      
      document.head.appendChild(link);
    }
  }, [settings, isLoading]);

  return null;
};
