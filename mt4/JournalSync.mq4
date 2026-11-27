//+------------------------------------------------------------------+
//|                                                  JournalSync.mq4 |
//|  Salje istoriju trejdova, otvorene pozicije i equity u Trading   |
//|  Journal. Ne otvara i ne zatvara pozicije - samo cita podatke.   |
//+------------------------------------------------------------------+
#property copyright "Trading Journal"
#property version   "1.00"
#property strict
#property description "Sinhronizacija trejdova sa Trading Journal aplikacijom."
#property description "Radi i na investor (read-only) prijavi. Nikad ne trguje."

#define EA_VERSION "1.0.0"

enum ENUM_SLEEP_MODE
  {
   SLEEP_OFF            = 0, // Ne sprecava sleep
   SLEEP_ALWAYS         = 1, // Racunar ne spava dok EA radi
   SLEEP_WHILE_IN_TRADE = 2  // Racunar ne spava dok postoji otvorena pozicija
  };

enum ENUM_DST_MODE
  {
   DST_US   = 0, // Server menja vreme po US pravilu (vecina brokera, FTMO)
   DST_EU   = 1, // Server menja vreme po EU pravilu
   DST_NONE = 2  // Server ne menja vreme
  };

input string          ApiUrl              = "https://TVOJ-PROJEKAT.pages.dev/api/sync"; // URL za sync
input string          ApiKey              = "";                     // API kljuc iz aplikacije
input ENUM_SLEEP_MODE PreventSleep        = SLEEP_WHILE_IN_TRADE;   // Sprecavanje sleep-a
input int             OpenSyncSec         = 15;                     // Slanje otvorenih pozicija (sek)
input int             SnapshotInTradeSec  = 60;                     // Snimak equity-ja u trejdu (sek)
input int             SnapshotIdleSec     = 900;                    // Snimak equity-ja van trejda (sek)
input ENUM_DST_MODE   ServerDst           = DST_US;                 // Letnje vreme servera
input int             FallbackGmtOffset   = 2;                      // Zimski GMT offset servera (dok se ne izmeri)
input int             BatchSize           = 200;                    // Trejdova po zahtevu

#import "kernel32.dll"
uint SetThreadExecutionState(uint esFlags);
#import

#define ES_SYSTEM_REQUIRED 0x00000001

//--- stanje
int      g_baseOffset      = 0;      // zimski offset servera u sekundama
bool     g_offsetMeasured  = false;
datetime g_lastTickLocal   = 0;
datetime g_initLocal       = 0;

bool     g_fullSyncPending = true;
int      g_histCursor      = 0;

int      g_lastHistTotal   = -1;
datetime g_histMaxClose    = 0;      // najkasnije vreme zatvaranja u istoriji (server vreme)
string   g_lastOpenSig     = "";

datetime g_lastOpenSend    = 0;
datetime g_lastSnapshot    = 0;
datetime g_nextAttempt     = 0;
int      g_failCount       = 0;
bool     g_fatal           = false;  // pogresan kljuc i sl. - ne pokusavaj stalno

string   g_status          = "Pokretanje...";
datetime g_lastOk          = 0;
int      g_sentTotal       = 0;

//+------------------------------------------------------------------+
int OnInit()
  {
   if(StringLen(ApiKey) < 10)
     {
      Alert("JournalSync: upisi ApiKey u podesavanjima EA-a.");
      return(INIT_PARAMETERS_INCORRECT);
     }
   if(StringFind(ApiUrl, "https://") != 0 || StringFind(ApiUrl, "TVOJ-PROJEKAT") >= 0)
     {
      Alert("JournalSync: upisi ispravan ApiUrl (https://.../api/sync).");
      return(INIT_PARAMETERS_INCORRECT);
     }

   g_initLocal = TimeLocal();
   string gv = OffsetGvName();
   if(GlobalVariableCheck(gv))
     {
      g_baseOffset = (int)GlobalVariableGet(gv);
      g_offsetMeasured = true;
     }
   else
      g_baseOffset = FallbackGmtOffset * 3600;

   g_fullSyncPending = true;
   g_histCursor = 0;
   EventSetTimer(1);
   UpdateComment();
   return(INIT_SUCCEEDED);
  }

//+------------------------------------------------------------------+
void OnDeinit(const int reason)
  {
   EventKillTimer();
   Comment("");
  }

//+------------------------------------------------------------------+
void OnTick()
  {
   g_lastTickLocal = TimeLocal();
  }

//+------------------------------------------------------------------+
void OnTimer()
  {
   MeasureOffset();
   TrackOpenExtremes();
   HandleSleep();

   if(g_fatal || TimeLocal() < g_nextAttempt)
     {
      UpdateComment();
      return;
     }

   // Pri prvom pokretanju sacekaj par sekundi da se izmeri vremenska zona servera
   if(!g_offsetMeasured && TimeLocal() - g_initLocal < 20)
      return;

   if(g_fullSyncPending)
     {
      FullSyncStep();
      UpdateComment();
      return;
     }

   int  openCount  = OpenCount();
   int  histTotal  = OrdersHistoryTotal();
   string openSig  = OpenSignature();
   bool histChanged = (histTotal != g_lastHistTotal);
   bool openChanged = (openSig != g_lastOpenSig);
   bool openDue     = (openCount > 0 && TimeLocal() - g_lastOpenSend >= OpenSyncSec);
   int  snapEvery   = (openCount > 0 ? SnapshotInTradeSec : SnapshotIdleSec);
   bool snapDue     = (TimeLocal() - g_lastSnapshot >= snapEvery);

   if(histChanged || openChanged || openDue || snapDue)
      IncrementalSync(histTotal, openSig, snapDue);

   UpdateComment();
  }

//+------------------------------------------------------------------+
//| Puna sinhronizacija cele istorije, u paketima                    |
//+------------------------------------------------------------------+
void FullSyncStep()
  {
   int total = OrdersHistoryTotal();
   string items = "";
   int count = 0;
   int i = g_histCursor;
   datetime maxClose = g_histMaxClose;

   for(; i < total && count < BatchSize; i++)
     {
      if(!OrderSelect(i, SELECT_BY_POS, MODE_HISTORY))
         continue;
      if(!IsJournalType(OrderType()))
         continue;
      if(OrderCloseTime() > maxClose)
         maxClose = OrderCloseTime();
      items = JoinItem(items, TradeJson(false));
      count++;
     }

   bool last = (i >= total);
   bool first = (g_histCursor == 0);
   string openTickets = "";
   if(first)
     {
      // prvi paket nosi i otvorene pozicije
      for(int j = 0; j < OrdersTotal(); j++)
        {
         if(!OrderSelect(j, SELECT_BY_POS, MODE_TRADES) || OrderType() > OP_SELL)
            continue;
         items = JoinItem(items, TradeJson(true));
         openTickets = JoinItem(openTickets, IntegerToString(OrderTicket()));
        }
     }

   string payload = "{" + BaseFields();
   payload += ",\"trades\":[" + items + "]";
   if(first)
      payload += ",\"open_tickets\":[" + openTickets + "]";
   if(last)
      payload += ",\"snapshot\":" + SnapshotJson();
   payload += "}";

   g_status = StringFormat("Puna sinhronizacija %d/%d...", i, total);
   if(!Send(payload))
      return;

   g_sentTotal += count;
   g_histCursor = i;
   g_histMaxClose = maxClose;
   if(last)
     {
      g_fullSyncPending = false;
      g_lastHistTotal = total;
      g_lastOpenSig = OpenSignature();
      g_lastOpenSend = TimeLocal();
      g_lastSnapshot = TimeLocal();
      g_status = StringFormat("Istorija poslata (%d stavki)", g_sentTotal);
      Print("JournalSync: puna sinhronizacija zavrsena, poslato ", g_sentTotal, " stavki.");
     }
  }

//+------------------------------------------------------------------+
//| Slanje novih zatvorenih trejdova + svih otvorenih pozicija       |
//+------------------------------------------------------------------+
void IncrementalSync(int histTotal, string openSig, bool withSnapshot)
  {
   string items = "";
   string closedTickets = "";
   int count = 0;
   datetime maxClose = g_histMaxClose;

   if(histTotal != g_lastHistTotal)
     {
      // sve sto je zatvoreno od poslednjeg poznatog zatvaranja (uz malu rezervu)
      datetime from = g_histMaxClose - 120;
      for(int i = 0; i < histTotal; i++)
        {
         if(!OrderSelect(i, SELECT_BY_POS, MODE_HISTORY) || !IsJournalType(OrderType()))
            continue;
         if(OrderCloseTime() < from)
            continue;
         if(OrderCloseTime() > maxClose)
            maxClose = OrderCloseTime();
         items = JoinItem(items, TradeJson(false));
         closedTickets = JoinItem(closedTickets, IntegerToString(OrderTicket()));
         count++;
        }
     }

   string openTickets = "";
   for(int j = 0; j < OrdersTotal(); j++)
     {
      if(!OrderSelect(j, SELECT_BY_POS, MODE_TRADES) || OrderType() > OP_SELL)
         continue;
      items = JoinItem(items, TradeJson(true));
      openTickets = JoinItem(openTickets, IntegerToString(OrderTicket()));
      count++;
     }

   string payload = "{" + BaseFields();
   payload += ",\"trades\":[" + items + "]";
   payload += ",\"open_tickets\":[" + openTickets + "]";
   if(withSnapshot)
      payload += ",\"snapshot\":" + SnapshotJson();
   payload += "}";

   if(!Send(payload))
      return;

   g_sentTotal += count;
   g_lastHistTotal = histTotal;
   g_histMaxClose = maxClose;
   g_lastOpenSig = openSig;
   g_lastOpenSend = TimeLocal();
   if(withSnapshot)
      g_lastSnapshot = TimeLocal();
   CleanupExtremes(closedTickets);
   g_status = "Sinhronizovano";
  }

//+------------------------------------------------------------------+
//| HTTP                                                             |
//+------------------------------------------------------------------+
bool Send(string payload)
  {
   char data[];
   char result[];
   string resultHeaders;
   int n = StringToCharArray(payload, data, 0, WHOLE_ARRAY, CP_UTF8);
   if(n > 0)
      ArrayResize(data, n - 1); // bez zavrsne nule

   string headers = "Content-Type: application/json\r\nX-Api-Key: " + ApiKey + "\r\n";
   ResetLastError();
   int code = WebRequest("POST", ApiUrl, headers, 20000, data, result, resultHeaders);

   if(code == -1)
     {
      int err = GetLastError();
      if(err == 4060 || err == 4014)
        {
         g_status = "URL nije dozvoljen: Tools > Options > Expert Advisors > Allow WebRequest";
         Print("JournalSync: dodaj ", ServerRoot(), " u Tools > Options > Expert Advisors > Allow WebRequest for listed URL.");
        }
      else
         g_status = "Greska mreze (" + IntegerToString(err) + "), ponovo uskoro";
      Backoff();
      return(false);
     }

   string body = CharArrayToString(result, 0, WHOLE_ARRAY, CP_UTF8);
   if(code == 200)
     {
      g_failCount = 0;
      g_lastOk = TimeLocal();
      return(true);
     }

   if(code == 401)
     {
      g_fatal = true;
      g_status = "Pogresan API kljuc - proveri podesavanja EA-a";
     }
   else if(StringFind(body, "account_mismatch") >= 0)
     {
      g_fatal = true;
      g_status = "Ovaj API kljuc pripada drugom MT4 nalogu";
     }
   else
     {
      g_status = "Server greska " + IntegerToString(code) + ", ponovo uskoro";
      Backoff();
     }
   Print("JournalSync: HTTP ", code, " ", body);
   return(false);
  }

//+------------------------------------------------------------------+
void Backoff()
  {
   g_failCount++;
   int wait = (int)MathMin(300, 5 * MathPow(2, MathMin(g_failCount, 6)));
   g_nextAttempt = TimeLocal() + wait;
  }

//+------------------------------------------------------------------+
string ServerRoot()
  {
   int p = StringFind(ApiUrl, "/", 8);
   return(p > 0 ? StringSubstr(ApiUrl, 0, p) : ApiUrl);
  }

//+------------------------------------------------------------------+
//| JSON                                                             |
//+------------------------------------------------------------------+
string BaseFields()
  {
   bool readOnly = (AccountInfoInteger(ACCOUNT_TRADE_ALLOWED) == 0);
   string s = "\"v\":1,\"ea_version\":\"" + EA_VERSION + "\"";
   s += ",\"account\":{";
   s += "\"login\":\"" + IntegerToString(AccountNumber()) + "\"";
   s += ",\"server\":" + JsonStr(AccountServer());
   s += ",\"company\":" + JsonStr(AccountCompany());
   s += ",\"currency\":" + JsonStr(AccountCurrency());
   s += ",\"balance\":" + Num(AccountBalance(), 2);
   s += ",\"equity\":" + Num(AccountEquity(), 2);
   s += ",\"margin\":" + Num(AccountMargin(), 2);
   s += ",\"free_margin\":" + Num(AccountFreeMargin(), 2);
   s += ",\"leverage\":" + IntegerToString(AccountLeverage());
   s += ",\"read_only\":" + (readOnly ? "true" : "false");
   s += "}";
   return(s);
  }

//+------------------------------------------------------------------+
string SnapshotJson()
  {
   return("{\"ts\":" + IntegerToString((long)TimeGMT()) +
          ",\"balance\":" + Num(AccountBalance(), 2) +
          ",\"equity\":" + Num(AccountEquity(), 2) +
          ",\"margin\":" + Num(AccountMargin(), 2) + "}");
  }

//+------------------------------------------------------------------+
//| Trenutno selektovan order -> JSON                                |
//+------------------------------------------------------------------+
string TradeJson(bool isOpen)
  {
   int type = OrderType();
   string typeStr = "buy";
   if(type == OP_SELL)
      typeStr = "sell";
   else if(type == 6)
      typeStr = "balance";
   else if(type == 7)
      typeStr = "credit";

   string s = "{";
   s += "\"ticket\":" + IntegerToString(OrderTicket());
   s += ",\"type\":\"" + typeStr + "\"";
   s += ",\"status\":\"" + (isOpen ? "open" : "closed") + "\"";
   s += ",\"symbol\":" + JsonStr(OrderSymbol());
   s += ",\"lots\":" + Num(OrderLots(), 2);
   s += ",\"open_time\":" + IntegerToString((long)ServerToUtc(OrderOpenTime()));
   s += ",\"close_time\":" + (isOpen ? "0" : IntegerToString((long)ServerToUtc(OrderCloseTime())));
   s += ",\"open_price\":" + Num(OrderOpenPrice(), 8);
   s += ",\"close_price\":" + (isOpen ? "0" : Num(OrderClosePrice(), 8));
   s += ",\"sl\":" + Num(OrderStopLoss(), 8);
   s += ",\"tp\":" + Num(OrderTakeProfit(), 8);
   s += ",\"commission\":" + Num(OrderCommission(), 2);
   s += ",\"swap\":" + Num(OrderSwap(), 2);
   s += ",\"profit\":" + Num(OrderProfit(), 2);
   s += ",\"magic\":" + IntegerToString(OrderMagicNumber());
   s += ",\"comment\":" + JsonStr(OrderComment());

   if(type <= OP_SELL)
     {
      double risk = RiskMoney();
      if(risk > 0)
         s += ",\"risk_money\":" + Num(risk, 2);
      string mn = ExtremeGvName(OrderTicket(), "mn");
      string mx = ExtremeGvName(OrderTicket(), "mx");
      if(GlobalVariableCheck(mn))
         s += ",\"min_profit\":" + Num(GlobalVariableGet(mn), 2);
      if(GlobalVariableCheck(mx))
         s += ",\"max_profit\":" + Num(GlobalVariableGet(mx), 2);
     }
   s += "}";
   return(s);
  }

//+------------------------------------------------------------------+
//| Novac u riziku od ulaza do SL-a (samo ako je SL na strani gubitka)|
//+------------------------------------------------------------------+
double RiskMoney()
  {
   double sl = OrderStopLoss();
   double op = OrderOpenPrice();
   if(sl <= 0)
      return(0);
   if(OrderType() == OP_BUY && sl >= op)
      return(0);
   if(OrderType() == OP_SELL && sl <= op)
      return(0);
   double tickSize = MarketInfo(OrderSymbol(), MODE_TICKSIZE);
   double tickValue = MarketInfo(OrderSymbol(), MODE_TICKVALUE);
   if(tickSize <= 0 || tickValue <= 0)
      return(0);
   return(MathAbs(op - sl) / tickSize * tickValue * OrderLots());
  }

//+------------------------------------------------------------------+
string JsonStr(string v)
  {
   string out = "";
   int len = StringLen(v);
   for(int i = 0; i < len; i++)
     {
      ushort c = StringGetCharacter(v, i);
      if(c == '"')
         out += "\\\"";
      else if(c == '\\')
         out += "\\\\";
      else if(c < 32)
         out += " ";
      else
         out += ShortToString(c);
     }
   return("\"" + out + "\"");
  }

//+------------------------------------------------------------------+
string Num(double v, int digits)
  {
   if(!MathIsValidNumber(v))
      return("0");
   return(DoubleToString(v, digits));
  }

//+------------------------------------------------------------------+
string JoinItem(string list, string item)
  {
   return(list == "" ? item : list + "," + item);
  }

//+------------------------------------------------------------------+
bool IsJournalType(int type)
  {
   return(type == OP_BUY || type == OP_SELL || type == 6 || type == 7);
  }

//+------------------------------------------------------------------+
int OpenCount()
  {
   int c = 0;
   for(int i = 0; i < OrdersTotal(); i++)
      if(OrderSelect(i, SELECT_BY_POS, MODE_TRADES) && OrderType() <= OP_SELL)
         c++;
   return(c);
  }

//+------------------------------------------------------------------+
string OpenSignature()
  {
   string s = "";
   for(int i = 0; i < OrdersTotal(); i++)
     {
      if(!OrderSelect(i, SELECT_BY_POS, MODE_TRADES) || OrderType() > OP_SELL)
         continue;
      s += IntegerToString(OrderTicket()) + ":" + DoubleToString(OrderLots(), 2) + ":" +
           DoubleToString(OrderStopLoss(), 8) + ":" + DoubleToString(OrderTakeProfit(), 8) + ";";
     }
   return(s);
  }

//+------------------------------------------------------------------+
//| MAE/MFE: najveci floating minus/plus, pamti se i posle restarta  |
//+------------------------------------------------------------------+
string ExtremeGvName(int ticket, string kind)
  {
   return("JS_" + IntegerToString(AccountNumber()) + "_" + IntegerToString(ticket) + "_" + kind);
  }

void TrackOpenExtremes()
  {
   for(int i = 0; i < OrdersTotal(); i++)
     {
      if(!OrderSelect(i, SELECT_BY_POS, MODE_TRADES) || OrderType() > OP_SELL)
         continue;
      double floating = OrderProfit() + OrderSwap() + OrderCommission();
      string mn = ExtremeGvName(OrderTicket(), "mn");
      string mx = ExtremeGvName(OrderTicket(), "mx");
      if(!GlobalVariableCheck(mn) || floating < GlobalVariableGet(mn))
         GlobalVariableSet(mn, floating);
      if(!GlobalVariableCheck(mx) || floating > GlobalVariableGet(mx))
         GlobalVariableSet(mx, floating);
     }
  }

void CleanupExtremes(string closedTickets)
  {
   if(closedTickets == "")
      return;
   string parts[];
   int n = StringSplit(closedTickets, ',', parts);
   for(int i = 0; i < n; i++)
     {
      int ticket = (int)StringToInteger(parts[i]);
      GlobalVariableDel(ExtremeGvName(ticket, "mn"));
      GlobalVariableDel(ExtremeGvName(ticket, "mx"));
     }
  }

//+------------------------------------------------------------------+
//| Sprecavanje sleep-a                                              |
//+------------------------------------------------------------------+
void HandleSleep()
  {
   bool want = (PreventSleep == SLEEP_ALWAYS) ||
               (PreventSleep == SLEEP_WHILE_IN_TRADE && OpenCount() > 0);
   if(!want)
      return;
   if(!TerminalInfoInteger(TERMINAL_DLLS_ALLOWED) || !MQLInfoInteger(MQL_DLLS_ALLOWED))
      return;
   SetThreadExecutionState(ES_SYSTEM_REQUIRED); // resetuje Windows tajmer neaktivnosti
  }

bool SleepBlockActive()
  {
   bool want = (PreventSleep == SLEEP_ALWAYS) ||
               (PreventSleep == SLEEP_WHILE_IN_TRADE && OpenCount() > 0);
   return(want && TerminalInfoInteger(TERMINAL_DLLS_ALLOWED) && MQLInfoInteger(MQL_DLLS_ALLOWED));
  }

//+------------------------------------------------------------------+
//| Vremenska zona servera                                           |
//+------------------------------------------------------------------+
string OffsetGvName()
  {
   return("JS_BaseOffset_" + IntegerToString(AccountNumber()));
  }

void MeasureOffset()
  {
   // meri se samo dok stizu tikovi, inace je TimeCurrent() zastareo (vikend)
   if(g_lastTickLocal == 0 || TimeLocal() - g_lastTickLocal > 30)
      return;
   int d = (int)(TimeCurrent() - TimeGMT());
   int r = (int)MathRound(d / 1800.0) * 1800;
   if(MathAbs(d - r) > 120 || MathAbs(r) > 14 * 3600)
      return;
   int base = r - (IsDst(TimeGMT()) ? 3600 : 0);
   if(!g_offsetMeasured || base != g_baseOffset)
     {
      bool changed = g_offsetMeasured;
      g_baseOffset = base;
      g_offsetMeasured = true;
      GlobalVariableSet(OffsetGvName(), base);
      Print("JournalSync: GMT offset servera (zimski) = ", base / 3600.0, "h");
      if(changed)
        {
         // vremena poslata sa pogresnim offsetom se ispravljaju ponovnim slanjem
         g_fullSyncPending = true;
         g_histCursor = 0;
        }
     }
  }

datetime ServerToUtc(datetime serverTime)
  {
   if(serverTime <= 0)
      return(0);
   datetime utc = serverTime - g_baseOffset;
   if(IsDst(utc))
      utc -= 3600;
   return(utc);
  }

datetime MakeDate(int year, int month, int day)
  {
   MqlDateTime dt;
   dt.year = year;
   dt.mon = month;
   dt.day = day;
   dt.hour = 0;
   dt.min = 0;
   dt.sec = 0;
   return(StructToTime(dt));
  }

datetime NthSunday(int year, int month, int n)
  {
   datetime first = MakeDate(year, month, 1);
   int dow = TimeDayOfWeek(first);
   int offset = (7 - dow) % 7;
   return(first + (offset + 7 * (n - 1)) * 86400);
  }

datetime LastSunday(int year, int month)
  {
   datetime nextFirst = (month == 12 ? MakeDate(year + 1, 1, 1) : MakeDate(year, month + 1, 1));
   datetime lastDay = nextFirst - 86400;
   return(lastDay - TimeDayOfWeek(lastDay) * 86400);
  }

bool IsDst(datetime utc)
  {
   if(ServerDst == DST_NONE)
      return(false);
   int y = TimeYear(utc);
   datetime start, end;
   if(ServerDst == DST_US)
     {
      start = NthSunday(y, 3, 2) + 7 * 3600;   // 2. nedelja marta, 02:00 New York
      end   = NthSunday(y, 11, 1) + 6 * 3600;  // 1. nedelja novembra, 02:00 New York
     }
   else
     {
      start = LastSunday(y, 3) + 3600;         // poslednja nedelja marta, 01:00 UTC
      end   = LastSunday(y, 10) + 3600;        // poslednja nedelja oktobra, 01:00 UTC
     }
   return(utc >= start && utc < end);
  }

//+------------------------------------------------------------------+
void UpdateComment()
  {
   string s = "JournalSync " + EA_VERSION + "\n";
   s += "Status: " + g_status + "\n";
   s += "Poslednji uspesan sync: " + (g_lastOk > 0 ? TimeToString(g_lastOk, TIME_DATE | TIME_SECONDS) : "-") + "\n";
   s += "Otvorenih pozicija: " + IntegerToString(OpenCount()) + "\n";
   s += "GMT offset servera: " + DoubleToString((g_baseOffset + (IsDst(TimeGMT()) ? 3600 : 0)) / 3600.0, 1) +
        "h" + (g_offsetMeasured ? "" : " (pretpostavka)") + "\n";
   if(PreventSleep != SLEEP_OFF)
     {
      if(!TerminalInfoInteger(TERMINAL_DLLS_ALLOWED) || !MQLInfoInteger(MQL_DLLS_ALLOWED))
         s += "Sleep: ukljuci 'Allow DLL imports' da bi radilo\n";
      else
         s += "Sleep: " + (SleepBlockActive() ? "racunar ne spava" : "normalno") + "\n";
     }
   if(AccountInfoInteger(ACCOUNT_TRADE_ALLOWED) == 0)
      s += "Prijava: investor (read-only)\n";
   Comment(s);
  }
//+------------------------------------------------------------------+
