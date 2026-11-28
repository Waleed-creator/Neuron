
import 'package:material_ui/material_ui.dart';


void main() {
  runApp(MyApp());
}

class MyApp extends StatelessWidget {
  const MyApp({super.key});
  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Neuron App',
      home: Scaffold(
        body: Center(
          child: Text('Welcome to NEURON'),
        ),
      ),
    );
  }
}