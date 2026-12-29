import { personaXText as tx } from "@/lib/personaXText";
import { useTranslation } from "react-i18next";
import { useState, useRef } from "react";
import { useLocation } from "wouter";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useUpload } from "@/hooks/use-upload";
import PersonaLayout from "@/components/PersonaLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AutoResizeTextarea } from "@/components/ui/auto-resize-textarea";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { useToast } from "@/hooks/use-toast";
import {
  ArrowLeft, ArrowRight, Check, Camera, ImageIcon,
  Globe, Lock, User, Sparkles
} from "lucide-react";

const buildPersonaFormSchema = () => z.object({
  name: z.string().min(1, tx("t276")).max(50, tx("t277")),
  description: z.string().max(300, tx("t278")).default(""),
  greeting: z.string().max(500, tx("t279")).default(""),
  tags: z.string().max(200, tx("t280")).default(""),
  isPublic: z.boolean().default(false),
  traits: z.string().max(200, tx("t281")).default(""),
  communicationStyle: z.string().max(200, tx("t282")).default(""),
  background: z.string().max(500, tx("t283")).default(""),
  speechStyle: z.string().max(200, tx("t284")).default(""),
});

type PersonaFormSchema = ReturnType<typeof buildPersonaFormSchema>;
type PersonaFormData = z.infer<PersonaFormSchema>;

const STEPS = [
  { get label() { return tx("t285"); }, icon: User },
  { get label() { return tx("t286"); }, icon: Sparkles },
  { get label() { return tx("t287"); }, icon: Camera },
];

export default function PersonaCreatePage() {
  useTranslation();
  const [, navigate] = useLocation();
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { uploadFile, isUploading } = useUpload();

  const [step, setStep] = useState(0);
  const [avatarObjectPath, setAvatarObjectPath] = useState<string | null>(null);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);

  const form = useForm<z.input<PersonaFormSchema>, unknown, PersonaFormData>({
    resolver: zodResolver(buildPersonaFormSchema()),
    defaultValues: {
      name: "",
      description: "",
      greeting: "",
      tags: "",
      isPublic: false,
      traits: "",
      communicationStyle: "",
      background: "",
      speechStyle: "",
    },
  });

  const watchedName = form.watch("name");
  const watchedTags = form.watch("tags") ?? "";
  const watchedIsPublic = form.watch("isPublic");
  const watchedDescription = form.watch("description");

  const handleImageSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => setAvatarPreview(ev.target?.result as string);
    reader.readAsDataURL(file);
    const result = await uploadFile(file);
    if (result) {
      setAvatarObjectPath(result.objectPath);
    } else {
      toast({ title: tx("t26"), variant: "destructive" });
    }
  };

  const saveMutation = useMutation({
    mutationFn: (data: PersonaFormData) =>
      apiRequest("POST", "/api/user-personas", {
        name: data.name.trim(),
        description: data.description.trim(),
        greeting: data.greeting.trim() || tx("t42", { p0: data.name.trim() }),
        avatarUrl: avatarObjectPath,
        personality: {
          traits: data.traits.split(",").map(t => t.trim()).filter(Boolean),
          communicationStyle: data.communicationStyle.trim(),
          background: data.background.trim(),
          speechStyle: data.speechStyle.trim(),
        },
        tags: data.tags.split(",").map(t => t.trim()).filter(Boolean),
        isPublic: data.isPublic,
      }).then(r => r.json()),
    onSuccess: (created: { id: string }) => {
      queryClient.invalidateQueries({ queryKey: ["/api/user-personas"] });
      queryClient.invalidateQueries({ queryKey: ["/api/user-personas/discover"] });
      queryClient.invalidateQueries({ queryKey: ["/api/user-personas/featured"] });
      toast({ title: tx("t288") });
      navigate(`/persona/${created.id}`);
    },
    onError: () => toast({ title: tx("t41"), variant: "destructive" }),
  });

  const handleNextStep = async () => {
    if (step === 0) {
      const valid = await form.trigger(["name", "description", "greeting", "tags"]);
      if (!valid) return;
    } else if (step === 1) {
      const valid = await form.trigger(["traits", "communicationStyle", "background", "speechStyle"]);
      if (!valid) return;
    }
    setStep(s => s + 1);
  };

  const onSubmit = (data: PersonaFormData) => {
    saveMutation.mutate(data);
  };

  const initials = watchedName.slice(0, 2).toUpperCase() || "?";
  const tagsPreview = watchedTags.split(",").map(t => t.trim()).filter(Boolean);

  return (
    <PersonaLayout>
      <div className="max-w-xl mx-auto w-full px-6 py-6">

        <h1 className="text-2xl font-bold text-slate-800 mb-6">{tx("t289")}</h1>

        <div className="flex items-center gap-2 mb-8">
          {STEPS.map((s, i) => (
            <div key={i} className="flex items-center gap-2">
              <div
                className={`flex items-center justify-center w-8 h-8 rounded-full text-sm font-bold transition-colors ${
                  i < step ? "bg-emerald-500 text-white" :
                  i === step ? "bg-emerald-600 text-white ring-4 ring-emerald-100" :
                  "bg-slate-200 text-slate-400"
                }`}
              >
                {i < step ? <Check className="w-4 h-4" /> : i + 1}
              </div>
              <span className={`text-sm font-medium ${i === step ? "text-emerald-700" : "text-slate-400"}`}>{s.label}</span>
              {i < STEPS.length - 1 && (
                <div className={`h-0.5 w-8 ${i < step ? "bg-emerald-400" : "bg-slate-200"}`} />
              )}
            </div>
          ))}
        </div>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)}>

            {step === 0 && (
              <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
                <FormField
                  control={form.control}
                  name="name"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{tx("t290")}{" "}<span className="text-red-500">*</span></FormLabel>
                      <FormControl>
                        <Input {...field} placeholder={tx("t54")} autoFocus />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="description"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{tx("t55")}</FormLabel>
                      <FormControl>
                        <AutoResizeTextarea {...field} placeholder={tx("t291")} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="greeting"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{tx("t57")}</FormLabel>
                      <FormControl>
                        <AutoResizeTextarea
                          {...field}
                          placeholder={tx("t292")}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="tags"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{tx("t67")}</FormLabel>
                      <FormControl>
                        <Input {...field} placeholder={tx("t68")} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="isPublic"
                  render={({ field }) => (
                    <FormItem>
                      <div className="flex items-center gap-3 pt-1">
                        <FormControl>
                          <Switch checked={field.value} onCheckedChange={field.onChange} />
                        </FormControl>
                        <Label className="cursor-pointer">
                          {field.value
                            ? <span className="text-emerald-600 flex items-center gap-1"><Globe className="w-3.5 h-3.5" />{tx("t78")}</span>
                            : <span className="text-slate-500 flex items-center gap-1"><Lock className="w-3.5 h-3.5" />{tx("t79")}</span>
                          }
                        </Label>
                      </div>
                    </FormItem>
                  )}
                />
              </div>
            )}

            {step === 1 && (
              <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
                <FormField
                  control={form.control}
                  name="traits"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{tx("t61")}</FormLabel>
                      <FormControl>
                        <Input {...field} placeholder={tx("t62")} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="communicationStyle"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{tx("t63")}</FormLabel>
                      <FormControl>
                        <Input {...field} placeholder={tx("t64")} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="speechStyle"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{tx("t65")}</FormLabel>
                      <FormControl>
                        <Input {...field} placeholder={tx("t66")} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="background"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{tx("t59")}</FormLabel>
                      <FormControl>
                        <AutoResizeTextarea {...field} placeholder={tx("t60")} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
            )}

            {step === 2 && (
              <div className="bg-white rounded-2xl border border-slate-200 p-6">
                <div className="flex flex-col items-center gap-4">
                  <div
                    className="relative group cursor-pointer"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    {avatarPreview ? (
                      <img src={avatarPreview} alt="avatar" className="w-32 h-32 rounded-full object-cover border-4 border-slate-200" />
                    ) : (
                      <div className="w-32 h-32 rounded-full bg-gradient-to-br from-emerald-400 to-teal-600 flex items-center justify-center text-white font-bold text-4xl border-4 border-slate-200">
                        {initials}
                      </div>
                    )}
                    <div className="absolute inset-0 rounded-full bg-black/40 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                      {isUploading
                        ? <div className="w-6 h-6 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        : <Camera className="w-7 h-7 text-white" />
                      }
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={isUploading}
                    className="text-sm text-emerald-600 hover:text-emerald-700 font-medium flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <ImageIcon className="w-4 h-4" />
                    {isUploading ? tx("t45") : avatarPreview ? tx("t46") : tx("t47")}
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={handleImageSelect}
                  />
                  {!avatarPreview && (
                    <p className="text-sm text-slate-400 text-center">
                      {tx("t293")}<br />{tx("t294")}
                    </p>
                  )}
                </div>

                <div className="mt-6 p-4 bg-slate-50 rounded-xl">
                  <p className="text-xs text-slate-500 mb-2 font-medium">{tx("t295")}</p>
                  <p className="font-semibold text-slate-800">{watchedName}</p>
                  {watchedDescription && <p className="text-sm text-slate-500 mt-0.5">{watchedDescription}</p>}
                  {tagsPreview.length > 0 && (
                    <div className="flex flex-wrap gap-1 mt-2">
                      {tagsPreview.map(tag => (
                        <span key={tag} className="text-[11px] bg-emerald-100 text-emerald-700 px-2 py-0.5 rounded-full">{tag}</span>
                      ))}
                    </div>
                  )}
                  <div className="flex items-center gap-1.5 mt-2 text-xs text-slate-500">
                    {watchedIsPublic ? <Globe className="w-3 h-3 text-emerald-500" /> : <Lock className="w-3 h-3" />}
                    {watchedIsPublic ? tx("t261") : tx("t262")}
                  </div>
                </div>
              </div>
            )}

            <div className="flex gap-3 mt-6">
              {step > 0 && (
                <Button type="button" variant="outline" onClick={() => setStep(s => s - 1)} className="flex-1 gap-2">
                  <ArrowLeft className="w-4 h-4" />{tx("t296")}
                </Button>
              )}
              {step < STEPS.length - 1 ? (
                <Button type="button" onClick={handleNextStep} className="flex-1 bg-emerald-600 hover:bg-emerald-700 gap-2">
                  {tx("t297")}{" "}<ArrowRight className="w-4 h-4" />
                </Button>
              ) : (
                <Button
                  type="submit"
                  disabled={saveMutation.isPending || isUploading}
                  className="flex-1 bg-emerald-600 hover:bg-emerald-700 gap-2"
                >
                  {saveMutation.isPending ? tx("t81") : <><Check className="w-4 h-4" />{tx("t298")}</>}
                </Button>
              )}
            </div>
          </form>
        </Form>
      </div>
    </PersonaLayout>
  );
}
