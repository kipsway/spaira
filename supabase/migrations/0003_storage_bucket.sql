-- Create storage bucket for square 1:1 photos and Noteit drawings
INSERT INTO storage.buckets (id, name, public)
VALUES ('spaira-media', 'spaira-media', true)
ON CONFLICT (id) DO NOTHING;

-- Allow authenticated users to upload media
CREATE POLICY "Authenticated upload spaira-media"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'spaira-media');

-- Allow public read of media URLs (bucket is public for fast CDN loading)
CREATE POLICY "Public read spaira-media"
ON storage.objects FOR SELECT
USING (bucket_id = 'spaira-media');
