import React from "react";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "../components/ui/card";
import { Input } from "../components/ui/input";
import { z } from "zod";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "../components/ui/form";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../components/ui/select";
import { Redirect } from "wouter";
import { Loader2, Home } from "lucide-react";

type RegisterFormValues = {
  email: string;
  name?: string;
  password: string;
  country: "DE" | "UK";
};

export default function Register(props) {
  const { t, i18n: i18nInstance } = useTranslation("auth");
  const { t: tCommon } = useTranslation("common");

  const registerSchema = z.object({
    email: z.string().email({ message: t("register.validation.emailInvalid") }),
    name: z.string().optional(),
    password: z.string().min(8, { message: t("register.validation.passwordMin") }),
    country: z.enum(["DE", "UK"]),
  });

  if (props.user) {
    return <Redirect to="/dashboard" />;
  }

  // The country defaults to match the current UI language (English -> UK,
  // German -> DE) — most visitors land here via "Create Account" without
  // ever touching the landing page's market toggle, and a stale
  // pm-pending-country value from an earlier visit shouldn't silently win
  // over what the visitor is looking at right now.
  const pendingCountry = i18nInstance.language === "de" ? "DE" : "UK";

  const form = useForm<RegisterFormValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      email: "",
      name: "",
      password: "",
      country: pendingCountry,
    },
  });

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const emailParam = params.get("email");
    if (emailParam) {
      form.setValue("email", emailParam);
    }
  }, []);

  const onSubmit = (data: RegisterFormValues) => {
    props.onSubmit(data);
  };

  return (
    <div className="flex flex-col min-h-screen bg-gradient-to-b from-background to-background/90">
      {props.onGoHome && (
        <header className="bg-white border-b border-slate-200">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="flex h-14 items-center">
              <button
                type="button"
                onClick={props.onGoHome}
                className="flex items-center text-slate-600 hover:text-slate-900 transition-colors"
              >
                <Home className="h-5 w-5 mr-2" />
                <span className="font-semibold">{tCommon("appName")}</span>
              </button>
            </div>
          </div>
        </header>
      )}
      <div className="flex flex-1">
        <div className="hidden md:flex md:w-1/2 bg-primary/10 flex-col justify-center items-center p-10">
          <div className="max-w-md min-w-0">
            <h1 className="text-3xl lg:text-4xl font-bold mb-6 break-all bg-gradient-to-r from-primary to-primary/70 bg-clip-text text-transparent">
              {t("register.hero.title")}
            </h1>
            <p className="text-muted-foreground mb-4 break-words">
              {t("register.hero.subtitle")}
            </p>
            <ul className="space-y-2">
              {(["solution", "communication", "storage", "financial"] as const).map((key) => (
                <li key={key} className="flex items-center">
                  <div className="rounded-full bg-primary/20 w-6 h-6 flex items-center justify-center mr-2">✓</div>
                  <span>{t(`register.hero.features.${key}`)}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
        <div className="w-full md:w-1/2 flex items-center justify-center px-4 py-10 sm:px-6">
          <Card className="w-full max-w-sm sm:max-w-md shadow-lg">
            <CardHeader className="p-5 sm:p-6">
              <CardTitle className="text-xl sm:text-2xl text-center">{t("register.title")}</CardTitle>
              <CardDescription className="text-center">
                {t("register.subtitle")}
              </CardDescription>
            </CardHeader>
            <CardContent className="p-5 sm:p-6 pt-0">
              <Form {...form}>
                <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
                  <FormField
                    control={form.control}
                    name="email"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t("register.email")}</FormLabel>
                        <FormControl>
                          <Input type="email" placeholder="john.doe@example.com" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="name"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t("register.name")}</FormLabel>
                        <FormControl>
                          <Input placeholder="John Doe" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="country"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t("register.country")}</FormLabel>
                        <Select onValueChange={field.onChange} value={field.value}>
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value="DE">{t("register.countryDe")}</SelectItem>
                            <SelectItem value="UK">{t("register.countryUk")}</SelectItem>
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="password"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t("register.password")}</FormLabel>
                        <FormControl>
                          <Input type="password" placeholder="••••••••" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  {props.error && (
                    <p role="alert" className="text-sm text-destructive">
                      {t(`register.errors.${props.error}`, { defaultValue: t("register.errors.other") })}
                    </p>
                  )}
                  <Button
                    type="submit"
                    className="w-full"
                    disabled={props.isPending}
                  >
                    {props.isPending ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        {t("register.submitting")}
                      </>
                    ) : (
                      t("register.submit")
                    )}
                  </Button>
                </form>
              </Form>
            </CardContent>
            <CardFooter className="flex flex-col space-y-2 p-5 sm:p-6 pt-0">
              <div className="text-sm text-muted-foreground text-center">
                {t("register.hasAccount")}{" "}
                <button
                  type="button"
                  onClick={props.showSignIn}
                  className="text-primary hover:underline font-medium"
                >
                  {t("register.loginLink")}
                </button>
              </div>
            </CardFooter>
          </Card>
        </div>
      </div>
    </div>
  );
}
