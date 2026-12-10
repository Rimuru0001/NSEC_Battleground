export const programStarters = {
  php: `<?php

function solve(array $args) {
    // Unpack the arguments and return the answer.
    return null;
}

$args = json_decode(stream_get_contents(STDIN), true, 512, JSON_THROW_ON_ERROR);
echo json_encode(solve($args), JSON_THROW_ON_ERROR), PHP_EOL;
`,
  cpp: `#include <iostream>
#include <string>

int main() {
    std::string input;
    std::getline(std::cin, input);

    // Parse the JSON array in input and print the answer.
    std::cout << "null\\n";
    return 0;
}
`,
  c: `#include <stdio.h>

int main(void) {
    // Parse the JSON array from stdin and print the answer.
    puts("null");
    return 0;
}
`,
  csharp: `using System;
using System.Text.Json;

class MainClass
{
    static object Solve(JsonElement[] args)
    {
        // Read the arguments and return the answer.
        return null;
    }

    static void Main()
    {
        var args = JsonSerializer.Deserialize<JsonElement[]>(Console.In.ReadToEnd());
        Console.WriteLine(JsonSerializer.Serialize(Solve(args)));
    }
}
`,
  d: `import std.stdio : readln, writeln;
import std.json : JSONValue, parseJSON;

JSONValue solve(JSONValue[] args) {
    // Read the arguments and return the answer.
    return JSONValue.init;
}

void main() {
    auto args = parseJSON(readln()).array;
    writeln(solve(args));
}
`,
  fsharp: `open System
open System.Text.Json

let solve (args: JsonElement) : obj =
    // Read the arguments and return the answer.
    null

[<EntryPoint>]
let main _ =
    use input = JsonDocument.Parse(Console.In.ReadToEnd())
    solve input.RootElement |> JsonSerializer.Serialize |> Console.WriteLine
    0
`,
  go: `package main

import (
    "encoding/json"
    "os"
)

func solve(args []json.RawMessage) interface{} {
    // Decode each argument and return the answer.
    return nil
}

func main() {
    var args []json.RawMessage
    if err := json.NewDecoder(os.Stdin).Decode(&args); err != nil {
        return
    }
    json.NewEncoder(os.Stdout).Encode(solve(args))
}
`,
  haskell: `main :: IO ()
main = do
    input <- getLine
    -- Parse the JSON array in input and print the answer.
    putStrLn "null"
`,
  java: `import java.io.BufferedReader;
import java.io.InputStreamReader;

public class Main {
    public static void main(String[] args) throws Exception {
        var reader = new BufferedReader(new InputStreamReader(System.in));
        String input = reader.readLine();

        // Parse the JSON array in input and print the answer.
        System.out.println("null");
    }
}
`,
  kotlin: `fun main() {
    val input = readLine() ?: return

    // Parse the JSON array in input and print the answer.
    println("null")
}
`,
  ocaml: `let () =
  let _input = read_line () in
  (* Parse the JSON array and print the answer. *)
  print_endline "null"
`,
  pascal: `program Main;
{$mode objfpc}{$H+}

var InputJSON: String;

begin
  ReadLn(InputJSON);
  { Parse the JSON array in InputJSON and print the answer. }
  WriteLn('null');
end.
`,
  perl: `use strict;
use warnings;
use JSON::PP qw(decode_json encode_json);

sub solve {
    my ($args) = @_;
    # Read the arguments and return the answer.
    return undef;
}

my $input = do { local $/; <STDIN> };
print encode_json(solve(decode_json($input))), "\\n";
`,
  python2: `import json
import sys

def solve(*args):
    # Read the arguments and return the answer.
    return None

if __name__ == '__main__':
    print(json.dumps(solve(*json.load(sys.stdin))))
`,
  ruby: `require 'json'

def solve(args)
  # Read the arguments and return the answer.
  nil
end

puts JSON.generate(solve(JSON.parse(STDIN.read)))
`,
  rust: `use std::io::{self, Read};

fn main() -> io::Result<()> {
    let mut input = String::new();
    io::stdin().read_to_string(&mut input)?;

    // Parse the JSON array in input and print the answer.
    println!("null");
    Ok(())
}
`,
  scala: `object Main {
  def main(args: Array[String]): Unit = {
    val input = scala.io.StdIn.readLine()

    // Parse the JSON array in input and print the answer.
    println("null")
  }
}
`
};
