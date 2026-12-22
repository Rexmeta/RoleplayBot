import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Loader2, Upload, RotateCcw, Video } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { queryClient } from '@/lib/queryClient';
import { toMediaUrl } from '@/lib/mediaUrl';
import { useTranslation } from "react-i18next";

interface DefaultVideoInfo {
  hasCustomVideo: boolean;
  url: string;
  storagePath?: string;
}

export function DefaultIntroVideoManager() {
  const { t } = useTranslation();
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isUploading, setIsUploading] = useState(false);

  const { data: videoInfo, refetch } = useQuery<DefaultVideoInfo>({
    queryKey: ['/api/admin/default-intro-video'],
    queryFn: async () => {
      const token = localStorage.getItem('authToken');
      const headers: Record<string, string> = {};
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const res = await fetch('/api/admin/default-intro-video', { headers, credentials: 'include' });
      if (!res.ok) throw new Error('Failed to fetch default video info');
      return res.json();
    },
  });

  const handleUpload = async (file: File) => {
    const validTypes = ['video/webm', 'video/mp4'];
    if (!validTypes.includes(file.type)) {
      toast({
        title: t("adminConsole.introVideo.unsupported"),
        description: t("adminConsole.introVideo.onlyWebmMp4"),
        variant: 'destructive',
      });
      return;
    }

    setIsUploading(true);
    try {
      const token = localStorage.getItem('authToken');
      const headers: Record<string, string> = { 'Content-Type': file.type };
      if (token) headers['Authorization'] = `Bearer ${token}`;

      const res = await fetch('/api/admin/default-intro-video', {
        method: 'POST',
        headers,
        credentials: 'include',
        body: file,
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error((err as any).message || t("adminConsole.introVideo.uploadFailed"));
      }

      toast({
        title: t("adminConsole.introVideo.uploaded"),
        description: t("adminConsole.introVideo.replaced"),
      });
      refetch();
      queryClient.invalidateQueries({ queryKey: ['/api/media/default-intro-video'] });
    } catch (error: any) {
      toast({
        title: t("adminConsole.introVideo.uploadFailed"),
        description: error.message || t("adminConsole.introVideo.uploadError"),
        variant: 'destructive',
      });
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleReset = async () => {
    try {
      const token = localStorage.getItem('authToken');
      const headers: Record<string, string> = {};
      if (token) headers['Authorization'] = `Bearer ${token}`;

      const res = await fetch('/api/admin/default-intro-video', {
        method: 'DELETE',
        headers,
        credentials: 'include',
      });
      if (!res.ok) throw new Error(t("adminConsole.introVideo.resetFailed"));

      toast({
        title: t("adminConsole.introVideo.resetDone"),
        description: t("adminConsole.introVideo.reverted"),
      });
      refetch();
      queryClient.invalidateQueries({ queryKey: ['/api/media/default-intro-video'] });
    } catch (error: any) {
      toast({
        title: t("adminConsole.introVideo.resetFailed"),
        description: error.message,
        variant: 'destructive',
      });
    }
  };

  const videoSrc = videoInfo?.hasCustomVideo
    ? toMediaUrl(videoInfo.url)
    : '/videos/intro_default.webm';

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Video className="h-5 w-5 text-blue-600" />
            <CardTitle>{t("adminConsole.introVideo.title")}</CardTitle>
            {videoInfo?.hasCustomVideo ? (
              <Badge variant="outline" className="text-blue-600 border-blue-300 text-xs">{t("adminConsole.introVideo.custom")}</Badge>
            ) : (
              <Badge variant="secondary" className="text-xs">{t("adminConsole.introVideo.default")}</Badge>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={isUploading}
              onClick={() => fileInputRef.current?.click()}
            >
              {isUploading ? (
                <><Loader2 className="h-4 w-4 mr-1.5 animate-spin" />{t("adminConsole.introVideo.uploading")}</>
              ) : (
                <><Upload className="h-4 w-4 mr-1.5" />{t("adminConsole.introVideo.replace")}</>
              )}
            </Button>
            {videoInfo?.hasCustomVideo && (
              <Button
                variant="ghost"
                size="sm"
                className="text-red-600 hover:text-red-700 hover:bg-red-50"
                onClick={handleReset}
              >
                <RotateCcw className="h-4 w-4 mr-1.5" />
                {t("adminConsole.introVideo.reset")}
              </Button>
            )}
          </div>
        </div>
        <p className="text-sm text-muted-foreground">
          {t("adminConsole.introVideo.note")}
        </p>
      </CardHeader>
      <CardContent>
        <input
          ref={fileInputRef}
          type="file"
          accept="video/webm,video/mp4"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) handleUpload(file);
          }}
        />
        <div className="relative w-full bg-slate-900 rounded-lg overflow-hidden border">
          <video
            key={videoSrc}
            src={videoSrc}
            controls
            className="w-full max-h-64 object-contain"
            preload="metadata"
            data-testid="default-intro-video-preview"
          />
        </div>
      </CardContent>
    </Card>
  );
}
